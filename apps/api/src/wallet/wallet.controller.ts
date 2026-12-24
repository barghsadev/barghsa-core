import { privateLogId } from '@barghsa/shared/log-privacy';
import {
  bankReceiptFields,
  positiveIrrInput,
  throwReceiptFieldErrors,
} from '../finance/receipt-input-fields.js';
import type { AgentPermission } from '@barghsa/shared/agent-permissions';
import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpException,
  Logger,
  NotFoundException,
  Param,
  Post,
  Req,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBody,
  ApiHeader,
  ApiOperation,
  ApiQuery,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { z } from 'zod';
import { ErrorCodes } from '@barghsa/shared/errors';
import { parseOnlineTopUpAmountIrR } from '@barghsa/shared/finance';
import { SessionAuthGuard } from '../session/session.guard.js';
import type { AuthenticatedRequest } from '../session/session.guard.js';
import { RateLimit } from '../rate-limit/rate-limit.decorator.js';
import { WalletService } from './wallet.service.js';
import { ProfilesService } from '../profiles/profiles.service.js';
import { OnlineTopUpService } from './online-topup.service.js';
import { BankReceiptTopUpService } from './bank-receipt-topup.service.js';
import { parseWalletHistoryQuery, readWalletHistory } from './wallet-history.js';
import { activeProfileSql } from '../profiles/profile-context.js';
import { withCustomerWalletAccess } from './customer-wallet-access.js';
import { RequiresCapability } from '../maintenance/maintenance.guard.js';
import { assertEmptyCommandBody } from '../common/empty-command-body.js';
import { ApiZodBody } from '../openapi/zod-body.decorator.js';

// PostgreSQL indexes these keys as text. Bound the encoded bytes before any
// lookup or reservation and never truncate two distinct requests to one key.
const maxReplayKeyBytes = 1024;
const replayKey = z
  .string()
  .min(1)
  .max(maxReplayKeyBytes)
  .refine(
    (key) =>
      !!key.trim() && !/[\p{Cc}\p{Cs}]/u.test(key) && Buffer.byteLength(key) <= maxReplayKeyBytes
  );
const replayHeader = {
  name: 'Idempotency-Key',
  required: false,
  description:
    'Required unless idempotencyKey is present in the body. The header takes precedence. Limit 1024 UTF-8 bytes.',
  schema: { type: 'string' as const, minLength: 1, maxLength: maxReplayKeyBytes },
};

/** Preserve the domain error for a malformed amount in an otherwise valid command. */
function rejectInvalidAmount(raw: unknown, issues: readonly { path: readonly PropertyKey[] }[]) {
  if (!raw || typeof raw !== 'object' || !('amount' in raw)) return;
  if (typeof raw.amount !== 'number' && typeof raw.amount !== 'string') return;
  if (issues.every(({ path }) => path[0] === 'amount'))
    httpError(
      ErrorCodes.VALIDATION_INPUT_INVALID,
      'Online top-up amount must be a positive integer IRR value'
    );
}

function topUpKey(header: string | undefined, body: string | undefined) {
  const key = header ?? body;
  if (!key?.trim())
    httpError(
      ErrorCodes.VALIDATION_INPUT_MISSING,
      'Idempotency-Key header (or idempotencyKey in the body) is required'
    );
  if (!replayKey.safeParse(key).success)
    httpError(ErrorCodes.VALIDATION_PARSE_ZOD, 'Invalid top-up idempotency key');
  return key.trim();
}

const TopUpReviewBodySchema = z
  .object({
    amount: positiveIrrInput,
    idempotencyKey: replayKey,
  })
  .strict();
const InitiateBodySchema = TopUpReviewBodySchema.extend({
  idempotencyKey: replayKey.optional(),
  expectedReviewHash: z.string().regex(/^[0-9a-f]{64}$/),
}).strict();

const BankReceiptFieldsSchema = z.strictObject({
  ...bankReceiptFields,
  bankName: z.string().trim().max(128).nullable().optional(),
});
const BankReceiptReviewBodySchema = BankReceiptFieldsSchema.extend({
  idempotencyKey: replayKey,
}).strict();
const BankReceiptBodySchema = BankReceiptFieldsSchema.extend({
  idempotencyKey: replayKey.optional(),
  expectedReviewHash: z.string().regex(/^[0-9a-f]{64}$/),
}).strict();

@ApiTags('Wallet')
@ApiBearerAuth()
@UseGuards(SessionAuthGuard)
@Controller('api/wallet')
export class WalletController {
  private readonly logger = new Logger(WalletController.name);

  constructor(
    private readonly walletService: WalletService,
    private readonly profilesService: ProfilesService,
    private readonly onlineTopUpService: OnlineTopUpService,
    private readonly bankReceiptTopUpService: BankReceiptTopUpService
  ) {}

  @Post(':profileId/bank-receipt-top-ups/review')
  @ApiZodBody(BankReceiptReviewBodySchema)
  @RequiresCapability('wallet_topup')
  @HttpCode(200)
  @RateLimit({
    namespace: 'wallet:bank-receipt-top-up-review:user',
    scope: 'user',
    limit: 30,
    windowMs: 60_000,
  })
  @ApiOperation({ summary: 'Review a bank-receipt top-up before creating a Pending entry' })
  async reviewBankReceiptTopUp(
    @Param('profileId') profileId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthenticatedRequest
  ) {
    assertUuid(profileId, 'profileId');
    await this.assertProfileAccess(req, profileId, 'bank-receipts:submit');
    const parsed = BankReceiptReviewBodySchema.safeParse(rawBody ?? {});
    if (!parsed.success) {
      throwReceiptFieldErrors(parsed.error.issues);
      httpError(ErrorCodes.VALIDATION_PARSE_ZOD, 'Bank receipt review fields are required');
    }
    return this.bankReceiptTopUpService.review({
      ...parsed.data,
      profileId,
      actorId: req.session.userId,
      sessionId: req.session.sessionId,
      csrfToken: req.session.csrfToken,
    });
  }

  /**
   * Verify that the authenticated user has access to the given profile.
   * Throws NotFoundException if the profile doesn't belong to the user.
   */
  private async assertProfileAccess(
    req: AuthenticatedRequest,
    profileId: string,
    permission: AgentPermission = 'wallet:view'
  ): Promise<void> {
    const profile = await this.profilesService.getAccessibleProfile(
      req.session.userId,
      profileId,
      permission
    );
    if (!profile) {
      throw new NotFoundException(`Profile ${profileId} not found or not accessible`);
    }
  }

  @Get(':profileId')
  @ApiOperation({ summary: 'Get wallet balance for a profile' })
  async getWallet(@Param('profileId') profileId: string, @Req() req: AuthenticatedRequest) {
    assertUuid(profileId, 'profileId');
    return withCustomerWalletAccess(req.session, profileId, 'wallet:view', async (client) => {
      this.logger.debug(
        `Wallet inquiry: user=${privateLogId('actor', req.session.userId)} profile=${privateLogId('profile', profileId)}`
      );
      const wallet = await this.walletService.getWallet(profileId, client);
      const limit = await this.walletService.resolveOnlineTopUpLimit();
      const limitFields =
        limit === null
          ? {}
          : {
              onlineTopUpLimit: limit.onlineTopUpLimit,
              configVersion: limit.configVersion,
            };
      if (!wallet) {
        return {
          balance: '0',
          currency: 'IRR',
          ...limitFields,
        };
      }
      return {
        balance: wallet.availableBalance.toString(),
        postedBalance: wallet.postedBalance.toString(),
        reservedBalance: wallet.reservedBalance.toString(),
        currency: 'IRR',
        ...limitFields,
      };
    });
  }

  @Post(':profileId/create')
  @ApiOperation({ summary: 'Create wallet for a profile' })
  @ApiBody({ required: false, schema: { type: 'object', additionalProperties: false } })
  @ApiResponse({ status: 201, description: 'Profile wallet available.' })
  @ApiResponse({ status: 400, description: 'Invalid profile ID or unexpected request body' })
  async createWallet(
    @Param('profileId') profileId: string,
    @Req() req: AuthenticatedRequest,
    @Body() body?: unknown
  ) {
    assertUuid(profileId, 'profileId');
    await this.assertProfileAccess(req, profileId, 'wallet:charge');
    assertEmptyCommandBody(body);
    return withCustomerWalletAccess(req.session, profileId, 'wallet:charge', async (client) => {
      this.logger.debug(
        `Wallet creation: user=${privateLogId('actor', req.session.userId)} profile=${privateLogId('profile', profileId)}`
      );
      const wallet = await this.walletService.createWallet(profileId, client);
      return {
        ok: true,
        balance: wallet.availableBalance.toString(),
        currency: 'IRR',
      };
    });
  }

  /** Review the current limit and payment outcome before gateway initiation. */
  @Post(':profileId/top-ups/review')
  @ApiZodBody(TopUpReviewBodySchema)
  @RequiresCapability('wallet_topup')
  @HttpCode(200)
  @RateLimit({ namespace: 'wallet:top-up-review:user', scope: 'user', limit: 30, windowMs: 60_000 })
  @ApiOperation({ summary: 'Review an online wallet top-up before starting payment' })
  async reviewOnlineTopUp(
    @Param('profileId') profileId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthenticatedRequest
  ) {
    assertUuid(profileId, 'profileId');
    await this.assertProfileAccess(req, profileId, 'wallet:charge');
    const parsed = TopUpReviewBodySchema.safeParse(rawBody ?? {});
    if (!parsed.success) {
      rejectInvalidAmount(rawBody, parsed.error.issues);
      httpError(ErrorCodes.VALIDATION_PARSE_ZOD, 'Online top-up amount is required');
    }
    const amountIrR = parseOnlineTopUpAmountIrR(parsed.data.amount);
    if (amountIrR === null)
      httpError(ErrorCodes.VALIDATION_INPUT_INVALID, 'Online top-up amount must be positive IRR');
    return this.onlineTopUpService.review(
      req.session,
      profileId,
      amountIrR,
      parsed.data.idempotencyKey
    );
  }

  /** Initiation creates a Pending intent; verified gateway payment credits the wallet. */
  @Post(':profileId/top-ups')
  @ApiZodBody(InitiateBodySchema)
  @RequiresCapability('wallet_topup')
  @HttpCode(201)
  @RateLimit({ namespace: 'wallet:top-up:user', scope: 'user', limit: 10, windowMs: 60_000 })
  @ApiOperation({ summary: 'Start an online wallet top-up and redirect to the payment gateway' })
  @ApiHeader(replayHeader)
  @ApiResponse({
    status: 201,
    description: 'Pending top-up created; client must redirect to redirectUrl.',
  })
  @ApiResponse({ status: 400, description: 'Invalid amount or over the configured limit' })
  @ApiResponse({ status: 401, description: 'Not authenticated' })
  @ApiResponse({ status: 404, description: 'Profile not found or not accessible' })
  @ApiResponse({
    status: 409,
    description: 'Idempotency key already used for a different operation',
  })
  async initiateOnlineTopUp(
    @Param('profileId') profileId: string,
    @Body() rawBody: unknown,
    @Headers('idempotency-key') idempotencyHeader: string | undefined,
    @Req() req: AuthenticatedRequest
  ) {
    assertUuid(profileId, 'profileId');
    await this.assertProfileAccess(req, profileId, 'wallet:charge');

    const parsed = InitiateBodySchema.safeParse(rawBody ?? {});
    if (!parsed.success) {
      rejectInvalidAmount(rawBody, parsed.error.issues);
      httpError(
        ErrorCodes.VALIDATION_PARSE_ZOD,
        'Online top-up body must include a numeric amount'
      );
    }

    const amountIrR = parseOnlineTopUpAmountIrR(parsed.data.amount);
    if (amountIrR === null) {
      httpError(
        ErrorCodes.VALIDATION_INPUT_INVALID,
        'Online top-up amount must be a positive integer IRR value'
      );
    }

    const idempotencyKey = topUpKey(idempotencyHeader, parsed.data.idempotencyKey);

    const result = await this.onlineTopUpService.initiate({
      actor: req.session,
      profileId,
      amountIrR,
      idempotencyKey,
      expectedReviewHash: parsed.data.expectedReviewHash,
    });

    this.logger.log(
      `Online top-up ${result.transactionId} initiated for profile ${privateLogId('profile', profileId)} by user ${privateLogId('actor', req.session.userId)}`
    );

    return {
      ok: true,
      transactionId: result.transactionId,
      amount: Number(result.amount),
      currency: 'IRR',
      state: result.state,
      redirectUrl: result.redirectUrl,
    };
  }

  /**
   * POST /api/wallet/:profileId/bank-receipt-top-ups
   *
   * Bank-receipt top-up (T-04.2.02.03): customer submits amount, date,
   * payer reference, attachment, and optional note. Creates a Pending
   * ledger row. The wallet is not credited until staff confirmation.
   */
  @Post(':profileId/bank-receipt-top-ups')
  @ApiZodBody(BankReceiptBodySchema)
  @RequiresCapability('wallet_topup')
  @HttpCode(201)
  @RateLimit({
    namespace: 'wallet:bank-receipt-top-up:user',
    scope: 'user',
    limit: 10,
    windowMs: 60_000,
  })
  @ApiOperation({ summary: 'Submit a bank-receipt wallet top-up (Pending until staff confirm)' })
  @ApiHeader(replayHeader)
  @ApiResponse({
    status: 201,
    description: 'Pending bank-receipt top-up created; balance unchanged.',
  })
  @ApiResponse({ status: 400, description: 'Invalid amount, date, payer reference, or attachment' })
  @ApiResponse({ status: 401, description: 'Not authenticated' })
  @ApiResponse({ status: 404, description: 'Profile not found or not accessible' })
  @ApiResponse({
    status: 409,
    description: 'Idempotency key already used for a different operation',
  })
  async submitBankReceiptTopUp(
    @Param('profileId') profileId: string,
    @Body() rawBody: unknown,
    @Headers('idempotency-key') idempotencyHeader: string | undefined,
    @Req() req: AuthenticatedRequest
  ) {
    assertUuid(profileId, 'profileId');
    await this.assertProfileAccess(req, profileId, 'bank-receipts:submit');

    const parsed = BankReceiptBodySchema.safeParse(rawBody ?? {});
    if (!parsed.success) {
      throwReceiptFieldErrors(parsed.error.issues);
      httpError(
        ErrorCodes.VALIDATION_PARSE_ZOD,
        'Bank receipt top-up body must include amount, paymentDate, payerReference, and attachmentKey'
      );
    }

    const idempotencyKey = topUpKey(idempotencyHeader, parsed.data.idempotencyKey);

    const result = await this.bankReceiptTopUpService.submit({
      profileId,
      amount: parsed.data.amount,
      paymentDate: parsed.data.paymentDate,
      payerReference: parsed.data.payerReference,
      attachmentKey: parsed.data.attachmentKey,
      customerNote: parsed.data.customerNote,
      bankName: parsed.data.bankName,
      idempotencyKey,
      expectedReviewHash: parsed.data.expectedReviewHash,
      actorId: req.session.userId,
      sessionId: req.session.sessionId,
      csrfToken: req.session.csrfToken,
    });

    this.logger.log(
      `Bank receipt top-up ${result.transactionId} submitted for profile ${privateLogId('profile', profileId)} by user ${privateLogId('actor', req.session.userId)}`
    );

    const response: BankReceiptTopUpResponse = {
      ok: true,
      transactionId: result.transactionId,
      amount: result.amount.toString(),
      currency: 'IRR',
      state: result.state,
      paymentDate: result.paymentDate,
      payerReference: result.payerReference,
      attachmentKey: result.attachmentKey,
    };
    return response;
  }

  @Get(':profileId/transactions')
  @ApiOperation({ summary: 'Get filtered, cursor-paginated history for the active profile' })
  @ApiQuery({ name: 'limit', required: false, type: Number, description: '1–100, default 50' })
  @ApiQuery({
    name: 'type',
    required: false,
    enum: ['topup', 'payment', 'refund', 'reservation', 'release', 'reversal', 'compensating'],
  })
  @ApiQuery({
    name: 'state',
    required: false,
    enum: ['Pending', 'Reserved', 'Completed', 'Failed', 'Rejected', 'Released', 'Reversed'],
  })
  @ApiQuery({ name: 'from', required: false, type: String, description: 'Inclusive ISO timestamp' })
  @ApiQuery({ name: 'to', required: false, type: String, description: 'Inclusive ISO timestamp' })
  @ApiQuery({
    name: 'until',
    required: false,
    type: String,
    description: 'Exclusive ISO timestamp; cannot be combined with the legacy inclusive to bound',
  })
  @ApiQuery({
    name: 'q',
    required: false,
    type: String,
    description:
      'Literal transaction ID, public reference/description or original bank receipt bank/reference substring, up to 120 characters',
  })
  @ApiQuery({
    name: 'min',
    required: false,
    type: String,
    description:
      'Inclusive exact IRR transaction magnitude lower bound, regardless of credit/debit sign',
  })
  @ApiQuery({
    name: 'max',
    required: false,
    type: String,
    description:
      'Inclusive exact IRR transaction magnitude upper bound, regardless of credit/debit sign',
  })
  @ApiQuery({ name: 'sort', required: false, enum: ['asc', 'desc'] })
  @ApiQuery({ name: 'cursor', required: false, type: String })
  @ApiResponse({
    status: 200,
    description: 'Wallet history; signed IRR amounts are exact decimal strings.',
    schema: {
      type: 'object',
      required: ['transactions', 'nextCursor'],
      properties: {
        nextCursor: { type: 'string', nullable: true },
        transactions: {
          type: 'array',
          items: {
            type: 'object',
            required: ['id', 'type', 'amount', 'state', 'refId', 'description', 'createdAt'],
            properties: {
              id: { type: 'string', format: 'uuid' },
              type: { type: 'string' },
              amount: { type: 'string', pattern: '^-?[0-9]+$', example: '9007199254740993' },
              state: { type: 'string' },
              refId: { type: 'string', nullable: true },
              description: { type: 'string', nullable: true },
              createdAt: { type: 'string', format: 'date-time' },
              bankReceipt: {
                type: 'object',
                description:
                  'Original bank receipt details only; settlement credits omit this field.',
                required: [
                  'paymentDate',
                  'payerReference',
                  'bankName',
                  'customerNote',
                  'rejectionReason',
                  'timeline',
                ],
                properties: {
                  paymentDate: { type: 'string', format: 'date', nullable: true },
                  payerReference: { type: 'string', nullable: true },
                  bankName: { type: 'string', nullable: true },
                  customerNote: { type: 'string', nullable: true },
                  rejectionReason: { type: 'string', nullable: true },
                  timeline: {
                    type: 'object',
                    required: ['events', 'awaiting'],
                    properties: {
                      awaiting: {
                        type: 'string',
                        enum: ['review', 'second_approval', null],
                        nullable: true,
                      },
                      events: {
                        type: 'array',
                        items: {
                          type: 'object',
                          required: ['state', 'occurredAt'],
                          properties: {
                            state: {
                              type: 'string',
                              enum: ['submitted', 'approval_requested', 'confirmed', 'rejected'],
                            },
                            occurredAt: { type: 'string', format: 'date-time', nullable: true },
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
  })
  async getTransactions(
    @Param('profileId') profileId: string,
    @Req() req: AuthenticatedRequest,
    @Query() rawQuery: unknown = {}
  ) {
    assertUuid(profileId, 'profileId');
    profileId = profileId.toLowerCase();
    const query = parseWalletHistoryQuery(rawQuery);
    return withCustomerWalletAccess(req.session, profileId, 'wallet:view', async (client) => {
      const active = await client.query(activeProfileSql('wallet:view'), [req.session.userId]);
      if (active.rows[0]?.id !== profileId) throw new NotFoundException('No active profile');
      return readWalletHistory(client, profileId, query, 'customer');
    });
  }
}

/** Bank-receipt top-up JSON: int8 amounts are decimal strings, never JS numbers. */
export interface BankReceiptTopUpResponse {
  ok: true;
  transactionId: string;
  amount: string;
  currency: 'IRR';
  state: 'Pending';
  paymentDate: string;
  payerReference: string;
  attachmentKey: string;
}

function httpError(
  def: { code: string; httpStatus: number },
  message: string,
  statusCode = def.httpStatus
): never {
  throw new HttpException({ statusCode, error: def.code, message }, statusCode);
}

function assertUuid(id: string, label: string): void {
  const parsed = z.string().uuid('Expected a UUID').safeParse(id);
  if (!parsed.success) {
    httpError(ErrorCodes.VALIDATION_PARSE_ZOD, `Invalid ${label}: expected a UUID`);
  }
}
