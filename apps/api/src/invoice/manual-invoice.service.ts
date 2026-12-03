import { lockInvoiceProfile } from './invoice-profile-lock.js';
import { requireStaffMutationPermission } from '../admin/staff-mutation-permission.js';
import { requireCurrentSession, requireSessionStepUp } from '../session/session-step-up.js';
import type { ValidatedSession } from '../session/session.service.js';
/**
 * ManualInvoiceService — staff-created custom invoices (T-04.1.02.02).
 *
 * Finance staff can create an invoice with N custom description+price
 * lines, optionally linked to a profile and/or contract (S-04.1.02
 * "Manual invoices"). The system:
 *
 *   1. validates the input lines and the target profile;
 *   2. calculates `lineTotal`, per-line `vatAmount` (half-up rounded to
 *      the nearest IRR on taxable lines) and the invoice `totalAmount`;
 *   3. persists the invoice (Draft, issue timestamps NULL) + its lines
 *      in ONE transaction;
 *   4. issues it (Draft → Unpaid) in the SAME transaction, setting
 *      issuedAt / payableFrom / dueAt and writing the canonical
 *      `invoice.issue` audit entry (S-04.1.01 audit rule);
 *   5. reads the result back INSIDE the transaction (read-your-own-writes)
 *      and only then COMMITs — a read failure can never be reported as a
 *      create failure for an already-committed invoice.
 *
 * Atomicity: the whole create+issue flow runs on a single DB connection
 * inside one BEGIN/COMMIT, with the state-machine transition joining the
 * caller's transaction via `TransitionOptions.client`. If anything fails
 * (validation, FK, issue), every row rolls back — no orphan Draft.
 *
 * Idempotency: an optional `idempotencyKey` is stored in the invoice
 * `metadata` and replayed inside the transaction. The lookup is scoped
 * to the same profile + `source = 'manual'`, and a SHA-256 fingerprint
 * of the normalized payload is stored so a reused key with a DIFFERENT
 * payload is rejected with a 409 instead of silently returning the wrong
 * invoice (no cross-profile disclosure). The durable idempotency-keys
 * framework (unique index, expiry) lands with C-04.CC.01.
 *
 * Money rules: all amounts are bigint IRR; floating point is forbidden;
 * VAT is rounded half-up per line (README §Invoices).
 */

import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import { getDbPool } from '@barghsa/db';
import type { PoolClient } from 'pg';
import {
  duePeriodTypeForManual,
  parseManualInvoiceReview,
  type ManualInvoiceReview,
} from '@barghsa/shared/finance';
import { v7 as uuidv7 } from 'uuid';
import { InvoiceStateMachineService } from './invoice-state-machine.service.js';
import type { TransitionResult } from './invoice-state-machine.service.js';
import type { TransactionClient } from './invoice-audit.repository.js';
import type { InvoiceState } from './invoice-state.model.js';
import {
  calculateManualInvoice,
  type CalculatedManualLine,
  type ManualInvoiceLineInput,
} from './manual-invoice.calculation.js';
import { buildManualInvoiceCalculationSnapshot } from './invoice-calculation-snapshot.js';
import { DueAtCalculationService } from './due-at.service.js';
import type { ResolvedInvoiceDueAt } from './due-at.service.js';
import { ReviewSnapshotService } from '../finance/review-snapshot.service.js';

const directoryArabic = 'يىك۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩';
const directoryNormalized = 'ییک01234567890123456789';
const matchesInvoiceRecipient = `($1='' OR NOT EXISTS (
  SELECT 1 FROM regexp_split_to_table(
    translate(lower($1),'${directoryArabic}','${directoryNormalized}'),'[[:space:]\u200c]+'
  ) AS terms(term)
  WHERE strpos(translate(lower(concat_ws(' ',p.title,p.first_name,p.last_name,lp.legal_name,u.username,p.id::text)),
    '${directoryArabic}','${directoryNormalized}'),term)=0
))`;

/** Command to create and issue one manual invoice. */
export interface CreateManualInvoiceCommand {
  /** Join an existing caller-owned transaction; the caller commits or rolls it back. */
  transactionClient?: PoolClient;
  /** Customer profile the invoice is issued to. */
  profileId: string;
  /** Optional contract reference (text FK placeholder, S-04.1.02). */
  contractId?: string;
  /** Custom lines entered by the staff member. At least one required. */
  lines: ManualInvoiceLineInput[];
  /** The finance staff member performing the action (FK `users.userId`). */
  actorUserId: string;
  /** Browser callers must bind their current session to the write transaction. */
  actorSession?: Pick<ValidatedSession, 'userId' | 'sessionId' | 'csrfToken'>;
  /** Opaque correlation ID for audit linkage. */
  correlationId?: string;
  /** Human-readable reason (audited). */
  reason?: string;
  /** Source IP of the staff member (audited). */
  ip?: string;
  /**
   * Idempotency key: retrying with the same key and the same payload
   * returns the existing invoice instead of creating a duplicate. A key
   * reused with a different payload is rejected with ConflictException.
   */
  idempotencyKey?: string;
  /** Exact reviewed financial snapshot for staff-issued invoices. */
  expectedReviewHash?: string;
  /** Explicit due date (>= now); defaults to issuedAt + configured days. */
  dueAt?: Date;
  /** Override "now" for tests. */
  now?: Date;
}

/** A persisted line as returned to the caller. */
export interface ManualInvoiceLineResult extends CalculatedManualLine {
  id: string;
  position: number;
}

/** Result of a successful create-and-issue. */
export interface ManualInvoiceResult {
  invoiceId: string;
  profileId: string;
  contractId: string | null;
  state: InvoiceState;
  totalAmount: bigint;
  lines: ManualInvoiceLineResult[];
  issuedAt: Date;
  payableFrom: Date;
  dueAt: Date | null;
  auditId: string;
  transition: TransitionResult;
}

/**
 * Normalized payload fingerprint so idempotency keys cannot be reused
 * for a different invoice. Covers every user-controlled payload field
 * (profile, contract, lines, due date); the actor is deliberately NOT
 * part of the fingerprint — the key identifies the operation, so a
 * retry by a different staff member replays the same invoice.
 */
export function fingerprintManualInvoice(cmd: {
  profileId: string;
  contractId?: string;
  lines: ManualInvoiceLineInput[];
  dueAt?: Date;
}): string {
  const normal = {
    profileId: cmd.profileId,
    contractId: cmd.contractId ?? null,
    dueAt: cmd.dueAt?.toISOString() ?? null,
    lines: cmd.lines.map((l) => ({
      description: l.description.trim(),
      quantity: l.quantity,
      unitPrice: l.unitPrice.toString(),
      vatRate: l.vatRate,
      isTaxable: l.isTaxable !== false,
    })),
  };
  return createHash('sha256').update(JSON.stringify(normal)).digest('hex');
}

function checkedCalculation(lines: ManualInvoiceLineInput[]) {
  try {
    const calculation = calculateManualInvoice(lines);
    if (calculation.totalAmount > 9_223_372_036_854_775_807n)
      throw new RangeError('Invoice total exceeds the supported int8 IRR amount');
    return calculation;
  } catch (error) {
    if (error instanceof RangeError) throw new BadRequestException(error.message);
    throw error;
  }
}

@Injectable()
export class ManualInvoiceService {
  private readonly logger = new Logger(ManualInvoiceService.name);

  constructor(
    private readonly stateMachine: InvoiceStateMachineService,
    private readonly dueAtCalculation: DueAtCalculationService
  ) {}

  private async requireContractScope(client: PoolClient, profileId: string, contractId?: string) {
    if (contractId === undefined) return;
    const result = await client.query(
      'SELECT id FROM contracts WHERE invoice_reference=$1 AND profile_id=$2 FOR SHARE',
      [contractId, profileId]
    );
    if (!result.rows.length) throw new NotFoundException('Invoice contract not found for profile');
  }

  private async financialReview(
    client: PoolClient,
    input: {
      profileId: string;
      contractId?: string;
      idempotencyKey: string;
      lines: ManualInvoiceLineInput[];
    },
    calculation: ReturnType<typeof calculateManualInvoice>,
    due: ResolvedInvoiceDueAt
  ): Promise<ManualInvoiceReview> {
    if (due.source === 'staff_override' || due.configDays === null || due.serviceType !== 'manual')
      throw new ConflictException('Manual invoice due rule cannot be reviewed');
    const profile = (
      await client.query<{ id: string; title: string; profileType: 'INDIVIDUAL' | 'LEGAL' }>(
        `SELECT p.id,
          COALESCE(NULLIF(lp.legal_name,''),NULLIF(trim(concat_ws(' ',p.first_name,p.last_name)),''),NULLIF(p.title,''),u.username) AS title,
          p.profile_type AS "profileType"
         FROM profiles p JOIN users u ON u.user_id=p.user_id
         LEFT JOIN legal_profiles lp ON lp.id=p.id WHERE p.id=$1`,
        [input.profileId]
      )
    ).rows[0];
    if (!profile) throw new NotFoundException('Invoice target not found');
    const subtotal = calculation.lines.reduce((sum, line) => sum + line.lineTotal, 0n);
    const vat = calculation.lines.reduce((sum, line) => sum + line.vatAmount, 0n);
    const review = new ReviewSnapshotService().create(
      {
        action: 'invoice.manual-issue',
        profileId: input.profileId,
        resourceId: input.idempotencyKey,
      },
      {
        currency: 'IRR' as const,
        profile,
        contractId: input.contractId ?? null,
        lines: calculation.lines.map((line) => ({
          description: line.description.trim(),
          quantity: line.quantity,
          unitPrice: line.unitPrice.toString(),
          vatRate: line.vatRate,
          isTaxable: line.isTaxable !== false,
          lineTotal: line.lineTotal.toString(),
          vatAmount: line.vatAmount.toString(),
        })),
        totals: {
          subtotal: subtotal.toString(),
          vat: vat.toString(),
          discount: '0' as const,
          total: calculation.totalAmount.toString(),
        },
        dueRule: {
          source: due.source,
          configDays: due.configDays,
          periodId: due.periodId,
          serviceType: 'manual' as const,
        },
        outcome: 'issue_unpaid_invoice' as const,
      }
    );
    const parsed = parseManualInvoiceReview(review);
    if (!parsed) throw new ConflictException('Manual invoice review requires reconciliation');
    return parsed;
  }

  async reviewManualInvoice(
    input: {
      profileId: string;
      contractId?: string;
      idempotencyKey: string;
      lines: ManualInvoiceLineInput[];
    },
    actor: Pick<ValidatedSession, 'userId' | 'sessionId' | 'csrfToken'>
  ): Promise<ManualInvoiceReview> {
    const calculation = checkedCalculation(input.lines);
    const client = await getDbPool().connect();
    try {
      await client.query('BEGIN');
      await lockInvoiceProfile(client, 'profile', input.profileId);
      await requireStaffMutationPermission(client, actor.userId, 'invoices:write');
      await requireCurrentSession(client, actor);
      await this.requireContractScope(client, input.profileId, input.contractId);
      const due = await this.dueAtCalculation.resolve(client, {
        serviceType: duePeriodTypeForManual(),
        issuedAt: new Date(),
      });
      const review = await this.financialReview(client, input, calculation, due);
      await requireCurrentSession(client, actor);
      await client.query('COMMIT');
      return review;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }

  async profileOptions(
    actor: Pick<ValidatedSession, 'userId' | 'sessionId' | 'csrfToken'>,
    search: string,
    before?: string
  ): Promise<{
    items: Array<{ id: string; title: string; profileType: string }>;
    nextBefore: string | null;
  }> {
    const client = await getDbPool().connect();
    try {
      await client.query('BEGIN');
      await requireStaffMutationPermission(client, actor.userId, 'invoices:write');
      await requireCurrentSession(client, actor);
      const cursor = before
        ? (
            await client.query<{ created_at: string }>(
              `SELECT p.created_at::text AS created_at FROM profiles p
               JOIN users u ON u.user_id=p.user_id
               LEFT JOIN legal_profiles lp ON lp.id=p.id
               WHERE p.id=$2 AND NOT p.archived
                 AND ${matchesInvoiceRecipient}`,
              [search, before]
            )
          ).rows[0]
        : null;
      if (before && !cursor) throw new NotFoundException('Profile cursor not found');
      const result = await client.query<{ id: string; title: string; profileType: string }>(
        `SELECT p.id,
                COALESCE(NULLIF(lp.legal_name,''),NULLIF(trim(concat_ws(' ',p.first_name,p.last_name)),''),NULLIF(p.title,''),u.username) AS title,
                p.profile_type AS "profileType"
         FROM profiles p JOIN users u ON u.user_id=p.user_id
         LEFT JOIN legal_profiles lp ON lp.id=p.id
         WHERE NOT p.archived
           AND ${matchesInvoiceRecipient}
           AND ($2::timestamptz IS NULL OR (p.created_at,p.id)<($2::timestamptz,$3::uuid))
         ORDER BY p.created_at DESC,p.id DESC LIMIT 51`,
        [search, cursor?.created_at ?? null, before ?? null]
      );
      await requireCurrentSession(client, actor);
      await client.query('COMMIT');
      return {
        items: result.rows.slice(0, 50),
        nextBefore: result.rows.length > 50 ? result.rows[49]!.id : null,
      };
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }

  /**
   * Create a manual invoice and issue it atomically.
   *
   * @throws BadRequestException on invalid lines, a non-positive total,
   *   or a due date in the past.
   * @throws NotFoundException when the profile does not exist.
   * @throws ConflictException when an idempotency key is reused with a
   *   different payload.
   */
  async createManualInvoice(cmd: CreateManualInvoiceCommand): Promise<ManualInvoiceResult> {
    // --- 1. Pure validation + calculation (throws RangeError) ---
    const calculation = checkedCalculation(cmd.lines);

    const now = cmd.now ?? new Date();
    if (cmd.dueAt !== undefined && cmd.dueAt.getTime() < now.getTime()) {
      throw new BadRequestException('dueAt cannot be in the past');
    }

    const ownedTransaction = !cmd.transactionClient;
    const client = cmd.transactionClient ?? (await getDbPool().connect());
    try {
      if (ownedTransaction) await client.query('BEGIN');
      await lockInvoiceProfile(client, 'profile', cmd.profileId);
      await requireStaffMutationPermission(client, cmd.actorUserId, 'invoices:write');
      if (cmd.actorSession) {
        if (cmd.actorSession.userId !== cmd.actorUserId)
          throw new BadRequestException('Invoice actor does not match the session');
        await requireSessionStepUp(client, cmd.actorSession);
      }
      await this.requireContractScope(client, cmd.profileId, cmd.contractId);

      // --- 3. Idempotency replay (same key + same payload → same invoice) ---
      if (cmd.idempotencyKey) {
        await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [
          JSON.stringify(['manual-invoice', cmd.profileId.toLowerCase(), cmd.idempotencyKey]),
        ]);
        const fingerprint = fingerprintManualInvoice(cmd);
        const existing = (await client.query(
          `SELECT id, metadata FROM invoices
           WHERE profile_id = $1
             AND metadata->>'source' = 'manual'
             AND metadata->>'idempotencyKey' = $2
           LIMIT 2 FOR SHARE`,
          [cmd.profileId, cmd.idempotencyKey]
        )) as { rows: Array<{ id: string; metadata: Record<string, unknown> | null }> };

        if (existing.rows.length > 1) {
          throw new ConflictException(
            'Multiple invoices use this request key; reconcile the existing records before retrying'
          );
        }
        if (existing.rows.length > 0) {
          const existingId = existing.rows[0]!.id;
          const storedFingerprint =
            (existing.rows[0]!.metadata as Record<string, unknown> | null)?.fingerprint ?? null;
          if (typeof storedFingerprint !== 'string' || !storedFingerprint) {
            throw new ConflictException(
              'The stored request cannot be verified; reconcile the existing invoice before retrying'
            );
          }
          if (storedFingerprint !== fingerprint) {
            throw new ConflictException(
              `Idempotency key ${cmd.idempotencyKey} was already used with a different payload`
            );
          }
          if (cmd.expectedReviewHash)
            new ReviewSnapshotService().assertStored(
              existing.rows[0]!.metadata,
              cmd.expectedReviewHash,
              {
                action: 'invoice.manual-issue',
                profileId: cmd.profileId,
                resourceId: cmd.idempotencyKey,
              }
            );

          const replayed = await this.loadInvoiceExcerpt(client, existingId, cmd);
          const auditId = await this.findIssueAuditId(client, existingId);

          if (cmd.actorSession) await requireSessionStepUp(client, cmd.actorSession);
          if (ownedTransaction) await client.query('COMMIT');
          return {
            ...replayed,
            auditId,
            transition: {
              invoiceId: existingId,
              fromState: 'Draft' as const,
              toState: 'Unpaid' as const,
              transition: 'Issue' as const,
              auditId,
            },
          };
        }
      }

      // --- 4. Resolve dueAt (issuedAt + config_days, or staff override) ---
      const due = await this.dueAtCalculation.resolve(client, {
        serviceType: duePeriodTypeForManual(),
        issuedAt: now,
        ...(cmd.dueAt !== undefined ? { staffOverride: cmd.dueAt } : {}),
      });
      const dueAt = due.dueAt;
      let financialReview: ManualInvoiceReview | null = null;
      if (cmd.expectedReviewHash) {
        if (!cmd.idempotencyKey)
          throw new BadRequestException('Reviewed manual invoice requires an idempotency key');
        financialReview = await this.financialReview(
          client,
          {
            profileId: cmd.profileId,
            ...(cmd.contractId === undefined ? {} : { contractId: cmd.contractId }),
            idempotencyKey: cmd.idempotencyKey,
            lines: cmd.lines,
          },
          calculation,
          due
        );
        new ReviewSnapshotService().assertConfirmed(financialReview, cmd.expectedReviewHash);
      }

      // --- 5. Insert the invoice (Draft, issue timestamps NULL) + snapshot ---
      const invoiceId = uuidv7();
      const calculationSnapshot = buildManualInvoiceCalculationSnapshot(cmd.lines, calculation);
      const metadata = JSON.stringify({
        source: 'manual',
        ...(financialReview ? { financialReview } : {}),
        generatedBy: cmd.actorUserId,
        due: {
          dueAt: dueAt.toISOString(),
          source: due.source,
          configDays: due.configDays,
          serviceType: due.serviceType,
          periodId: due.periodId,
        },
        ...(cmd.idempotencyKey
          ? {
              idempotencyKey: cmd.idempotencyKey,
              fingerprint: fingerprintManualInvoice(cmd),
            }
          : {}),
        calculation: {
          lines: calculation.lines.map((l) => ({
            description: l.description,
            quantity: l.quantity,
            unitPrice: l.unitPrice.toString(),
            vatRate: l.vatRate,
            isTaxable: l.isTaxable,
            lineTotal: l.lineTotal.toString(),
            vatAmount: l.vatAmount.toString(),
          })),
          totalAmount: calculation.totalAmount.toString(),
          rounding: 'half-up-to-nearest-IRR',
        },
      });

      await client.query(
        `INSERT INTO invoices (id, profile_id, contract_id, type, state, total_amount, issued_at, payable_from, due_at, metadata, invoice_calculation_snapshot)
         VALUES ($1, $2, $3, 'manual', 'Draft', $4, NULL, NULL, $5, $6::jsonb, $7::jsonb)`,
        [
          invoiceId,
          cmd.profileId,
          cmd.contractId ?? null,
          calculation.totalAmount,
          dueAt,
          metadata,
          JSON.stringify(calculationSnapshot),
        ]
      );

      // --- 6. Insert the lines (position = entry order) ---
      for (const [index, line] of calculation.lines.entries()) {
        await client.query(
          `INSERT INTO invoice_lines
             (id, invoice_id, description, quantity, unit_price, line_total, vat_rate, vat_amount, is_taxable, position)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
          [
            uuidv7(),
            invoiceId,
            line.description,
            line.quantity,
            line.unitPrice,
            line.lineTotal,
            line.vatRate,
            line.vatAmount,
            line.isTaxable,
            index,
          ]
        );
      }

      // --- 7. Issue: Draft → Unpaid on the SAME transaction ---
      const transition = await this.stateMachine.transition(invoiceId, 'Draft', 'Unpaid', {
        actorUserId: cmd.actorUserId,
        // exactOptionalPropertyTypes: only spread present fields
        ...(cmd.correlationId !== undefined ? { correlationId: cmd.correlationId } : {}),
        ...(cmd.reason !== undefined ? { reason: cmd.reason } : {}),
        ...(cmd.ip !== undefined ? { ip: cmd.ip } : {}),
        now,
        client,
      });

      // --- 7. Read back INSIDE the transaction (read-your-own-writes):
      //      a read failure here rolls back everything and cannot be
      //      reported as a create failure for a committed invoice. ---
      const excerpt = await this.loadInvoiceExcerpt(client, invoiceId, cmd);

      if (cmd.actorSession) await requireSessionStepUp(client, cmd.actorSession);
      if (ownedTransaction) await client.query('COMMIT');
      return { ...excerpt, auditId: transition.auditId, transition };
    } catch (error) {
      if (ownedTransaction) await client.query('ROLLBACK').catch(() => {});
      if (
        error instanceof BadRequestException ||
        error instanceof NotFoundException ||
        error instanceof ConflictException
      ) {
        throw error;
      }
      this.logger.error('Manual invoice creation failed');
      throw error;
    } finally {
      if (ownedTransaction) client.release();
    }
  }

  /**
   * Find the `invoice.issue` audit entry id for an invoice.
   *
   * The lookup narrows on the indexed `event` column FIRST, so the
   * TEXT→jsonb cast on `metadata` is only evaluated for matching rows
   * (audit_log.metadata is TEXT holding JSON; a global cast would 22P02
   * on any non-JSON row written by another service).
   */
  private async findIssueAuditId(client: TransactionClient, invoiceId: string): Promise<string> {
    const auditResult = (await client.query(
      `SELECT id FROM audit_log
       WHERE event = 'invoice.issue'
         AND metadata::jsonb->>'invoiceId' = $1
         AND metadata::jsonb->>'fromState' = 'Draft'
         AND metadata::jsonb->>'toState' = 'Unpaid'
         AND metadata::jsonb->>'transition' = 'issue'
       LIMIT 2`,
      [invoiceId]
    )) as { rows: Array<{ id: string }> };
    if (auditResult.rows.length !== 1)
      throw new ConflictException(
        'The invoice issue audit cannot be verified; reconcile the existing invoice before retrying'
      );
    return auditResult.rows[0]!.id;
  }

  /**
   * Load one invoice (state/totals/dates) with its lines in display order.
   * Queries run on the provided (transaction-scoped or pool) client.
   */
  private async loadInvoiceExcerpt(
    client: TransactionClient,
    invoiceId: string,
    scope: Pick<CreateManualInvoiceCommand, 'profileId' | 'contractId'>
  ): Promise<Omit<ManualInvoiceResult, 'auditId' | 'transition'>> {
    const invoiceResult = (await client.query(
      `SELECT id, profile_id, contract_id, state, total_amount,
              issued_at, payable_from, due_at
       FROM invoices WHERE id = $1 AND profile_id = $2 AND type = 'manual'
         AND contract_id IS NOT DISTINCT FROM $3::text`,
      [invoiceId, scope.profileId, scope.contractId ?? null]
    )) as {
      rows: Array<{
        id: string;
        profile_id: string;
        contract_id: string | null;
        state: string;
        total_amount: string;
        issued_at: Date | null;
        payable_from: Date | null;
        due_at: Date | null;
      }>;
    };
    const row = invoiceResult.rows[0];
    if (!row) throw new ConflictException('Manual invoice linkage requires reconciliation');
    if (!row.issued_at || !row.payable_from) {
      throw new ConflictException(
        'The invoice issue timestamps are missing; reconcile the existing invoice before retrying'
      );
    }

    const linesResult = (await client.query(
      `SELECT id, description, quantity, unit_price, line_total,
              vat_rate, vat_amount, is_taxable, position
       FROM invoice_lines
       WHERE invoice_id = $1
       ORDER BY position ASC, created_at ASC`,
      [invoiceId]
    )) as {
      rows: Array<{
        id: string;
        description: string;
        quantity: number;
        unit_price: string;
        line_total: string;
        vat_rate: number;
        vat_amount: string;
        is_taxable: boolean;
        position: number;
      }>;
    };

    return {
      invoiceId: row.id,
      profileId: row.profile_id,
      contractId: row.contract_id,
      // The state is read from the DB — never cast. Fresh creates are
      // 'Unpaid' after the Issue transition; replayed invoices may have
      // moved on (paid/cancelled) and are reported truthfully.
      state: row.state as InvoiceState,
      totalAmount: BigInt(row.total_amount),
      issuedAt: row.issued_at,
      payableFrom: row.payable_from,
      dueAt: row.due_at,
      lines: linesResult.rows.map((l) => ({
        id: l.id,
        description: l.description,
        quantity: l.quantity,
        unitPrice: BigInt(l.unit_price),
        lineTotal: BigInt(l.line_total),
        vatRate: l.vat_rate,
        vatAmount: BigInt(l.vat_amount),
        isTaxable: l.is_taxable,
        position: l.position,
      })),
    };
  }
}
