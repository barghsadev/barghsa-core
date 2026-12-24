import { ReceiptQueueQuerySchema, type ReceiptQueuePage } from '../common/receipt-queue-query.js';
import { readReceiptEmergencyOverrideReason } from './receipt-emergency-override.js';
import { hasStaffPermission } from '../session/staff-permissions.js';
import { recheckStaffAuthorityAfter } from './staff-read-authority.js';
import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  HttpException,
  HttpStatus,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBody,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { z } from 'zod';
import {
  parseHistoryQuery,
  parseDateRangeFilter,
  parseNumberRange,
  HISTORY_SORT_OPTIONS,
} from '@barghsa/shared/validation';
import { ErrorCodes } from '@barghsa/shared/errors';
import {
  BANK_RECEIPT_REJECT_REASON_MAX_LENGTH,
  APPROVAL_REVIEW_REASON_MAX_LENGTH,
  INVOICE_BANK_RECEIPT_CONFIRM_PERMISSION,
} from '@barghsa/shared/finance';
import { SessionAuthGuard, type AuthenticatedRequest } from '../session/session.guard.js';
import { StepUpGuard, RequiresStepUp } from '../session/step-up.guard.js';
import { CorrelationIdProvider } from '../common/correlation-id.middleware.js';
import { RateLimit } from '../rate-limit/rate-limit.decorator.js';
import {
  InvoiceBankReceiptConfirmationService,
  type InvoiceBankReceiptAllocationPreviewDto,
  type InvoiceBankReceiptConfirmDto,
  type InvoiceBankReceiptHistoryPageDto,
} from '../invoice/invoice-bank-receipt-confirmation.service.js';

const receiptReviewCommand = z.strictObject({
  emergencyOverrideReason: z.unknown().optional(),
});
const receiptConfirmationCommand = receiptReviewCommand.extend({
  expectedReviewHash: z.string().regex(/^[a-f0-9]{64}$/),
});

const HistoryQuerySchema = z
  .object({
    state: z.enum(['Confirmed', 'Rejected']).optional(),
    invoiceId: z.string().uuid().optional(),
    q: z.string().optional(),
    sort: z.enum(HISTORY_SORT_OPTIONS).optional(),
    from: z.string().optional(),
    to: z.string().optional(),
    min: z.string().optional(),
    max: z.string().optional(),
    beforeAt: z.string().datetime({ offset: true }).optional(),
    beforeId: z.string().uuid().optional(),
  })
  .strict()
  .refine((value) => Boolean(value.beforeAt) === Boolean(value.beforeId))
  .refine((value) => parseHistoryQuery(value.q, value.sort) !== null)
  .refine((value) => parseDateRangeFilter(value.from, value.to) !== null)
  .refine((value) => parseNumberRange(value.min, value.max) !== null);

function httpError(code: string, message: string, statusCode = 400, details?: unknown): never {
  throw new HttpException(
    { statusCode, error: code, message, ...(details ? { details } : {}) },
    statusCode
  );
}

function requestIp(req: AuthenticatedRequest): string {
  return req.ip ?? req.socket?.remoteAddress ?? 'unknown';
}

function assertUuid(id: string, label = 'receiptId'): void {
  const parsed = z.string().uuid('Expected a UUID').safeParse(id);
  if (!parsed.success) {
    httpError(ErrorCodes.VALIDATION_PARSE_ZOD.code, `Invalid ${label}: expected a UUID`, 400);
  }
}

/**
 * Staff invoice bank-receipt confirmation and rejection API
 * (T-04.3.01.03 / T-04.3.01.04 / S-04.3.01).
 *
 * Finance staff list Submitted / UnderReview receipts, inspect the scan,
 * preview the invoice vs wallet split, confirm, or reject with a
 * customer-visible reason. Confirm allocates `min(receipt, remaining)`
 * onto the invoice and credits only the excess to the profile wallet via
 * a distinct `WalletService.credit()` idempotency key. Staff cannot
 * over-settle `paid_amount`. Reject stores `rejection_reason`, never
 * changes invoice or wallet balances, and notifies the customer.
 *
 * Dual-approval for amounts at or above the admin-configured threshold
 * (T-04.3.01.05) parks the first confirmation until a second, different
 * finance staff member confirms.
 *
 * Security:
 * - Every route requires an authenticated session with the
 *   `admin:finance:invoices:bank-receipt-confirm` capability. Capabilities are read from current database roles.
 * - Confirm and reject require recent step-up verification
 *   (`@RequiresStepUp()`) — payment confirmation is a financial action.
 */
@ApiTags('Admin · Invoice bank receipts')
@ApiBearerAuth()
@UseGuards(SessionAuthGuard, StepUpGuard)
@Controller('api/admin/invoices/bank-receipts')
export class InvoiceBankReceiptConfirmationController {
  constructor(
    private readonly service: InvoiceBankReceiptConfirmationService,
    private readonly correlationId: CorrelationIdProvider
  ) {}

  private assertConfirmPermission(req: AuthenticatedRequest): void {
    if (!hasStaffPermission(req, INVOICE_BANK_RECEIPT_CONFIRM_PERMISSION)) {
      httpError(
        ErrorCodes.AUTHZ_FORBIDDEN.code,
        `Admin role required (${INVOICE_BANK_RECEIPT_CONFIRM_PERMISSION})`,
        HttpStatus.FORBIDDEN
      );
    }
  }

  private readForStaff<T>(req: AuthenticatedRequest, read: () => Promise<T>): Promise<T> {
    return recheckStaffAuthorityAfter(req.session, INVOICE_BANK_RECEIPT_CONFIRM_PERMISSION, read);
  }

  @Get()
  @ApiOperation({ summary: 'List invoice bank receipts awaiting finance confirmation' })
  @ApiResponse({
    status: 200,
    description:
      'At most 25 Submitted / UnderReview receipts in submission order (oldest first by default), with items and a nullable nextCursor. Supply both exact cursor fields to fetch the next page.',
  })
  @ApiResponse({ status: 400, description: 'Invalid or ambiguous receipt queue query' })
  @ApiResponse({ status: 403, description: 'Finance permission required' })
  @ApiQuery({
    name: 'q',
    required: false,
    description:
      'Literal receipt, invoice/profile ID, bank name or payer reference substring, up to 120 characters',
  })
  @ApiQuery({ name: 'sort', required: false, enum: ['submitted_at:asc', 'submitted_at:desc'] })
  @ApiQuery({
    name: 'beforeAt',
    required: false,
    description: 'Exact timestamp from the next-page cursor',
  })
  @ApiQuery({ name: 'beforeId', required: false, format: 'uuid' })
  async list(
    @Req() req: AuthenticatedRequest,
    @Query() raw: unknown = {}
  ): Promise<ReceiptQueuePage<InvoiceBankReceiptConfirmDto>> {
    this.assertConfirmPermission(req);
    const parsed = ReceiptQueueQuerySchema.safeParse(raw);
    if (!parsed.success)
      httpError(ErrorCodes.VALIDATION_INPUT_INVALID.code, 'Invalid receipt queue query');
    return this.readForStaff(req, () => this.service.listPendingPage(parsed.data));
  }

  @Get('history')
  @ApiOperation({ summary: 'Search and filter confirmed and rejected invoice receipts' })
  @ApiQuery({
    name: 'q',
    required: false,
    type: String,
    description:
      'Literal receipt/invoice/profile ID, bank name or payer reference substring, up to 120 characters',
  })
  @ApiQuery({
    name: 'sort',
    required: false,
    enum: HISTORY_SORT_OPTIONS,
    description: 'Submission order, newest first by default',
  })
  @ApiQuery({
    name: 'from',
    required: false,
    type: String,
    description: 'Inclusive submission timestamp in canonical UTC milliseconds',
  })
  @ApiQuery({
    name: 'to',
    required: false,
    type: String,
    description: 'Exclusive submission timestamp in canonical UTC milliseconds',
  })
  @ApiQuery({
    name: 'min',
    required: false,
    type: String,
    description: 'Inclusive exact IRR amount lower bound',
  })
  @ApiQuery({
    name: 'max',
    required: false,
    type: String,
    description: 'Inclusive exact IRR amount upper bound',
  })
  @ApiQuery({ name: 'state', required: false, enum: ['Confirmed', 'Rejected'] })
  @ApiQuery({ name: 'invoiceId', required: false, format: 'uuid' })
  @ApiQuery({ name: 'beforeAt', required: false, format: 'date-time' })
  @ApiQuery({ name: 'beforeId', required: false, format: 'uuid' })
  @ApiResponse({
    status: 200,
    description:
      'At most 25 receipts and an exact timestamp/UUID cursor for the next page in the selected order.',
  })
  @ApiResponse({ status: 400, description: 'Invalid filters or cursor' })
  @ApiResponse({ status: 403, description: 'Finance permission required' })
  async history(
    @Req() req: AuthenticatedRequest,
    @Query() raw: Record<string, unknown>
  ): Promise<InvoiceBankReceiptHistoryPageDto> {
    this.assertConfirmPermission(req);
    const parsed = HistoryQuerySchema.safeParse(raw);
    if (!parsed.success)
      httpError(ErrorCodes.VALIDATION_PARSE_ZOD.code, 'Invalid receipt history filters');
    const query = parseHistoryQuery(parsed.data.q, parsed.data.sort)!;
    const dates = parseDateRangeFilter(parsed.data.from, parsed.data.to)!;
    const amounts = parseNumberRange(parsed.data.min, parsed.data.max)!;
    return this.readForStaff(req, () =>
      this.service.listHistory({ ...parsed.data, ...query, ...dates, ...amounts })
    );
  }

  @Get(':receiptId/allocation')
  @ApiOperation({
    summary: 'Preview invoice vs wallet split for an invoice bank receipt (staff)',
    description:
      'If the receipt exceeds invoice remaining, the excess is a wallet credit and the invoice is not over-settled.',
  })
  @ApiParam({ name: 'receiptId', format: 'uuid' })
  @ApiResponse({ status: 200, description: 'Allocation preview (invoice remaining vs excess).' })
  @ApiResponse({ status: 403, description: 'Finance permission required' })
  @ApiResponse({ status: 404, description: 'Receipt or invoice not found' })
  @ApiResponse({ status: 409, description: 'Invoice cannot receive a bank-receipt allocation' })
  async allocation(
    @Req() req: AuthenticatedRequest,
    @Param('receiptId') receiptId: string
  ): Promise<InvoiceBankReceiptAllocationPreviewDto> {
    this.assertConfirmPermission(req);
    assertUuid(receiptId);
    return this.readForStaff(req, () => this.service.previewAllocation(receiptId));
  }

  @Get(':receiptId')
  @ApiOperation({ summary: 'Get an invoice bank receipt for staff review' })
  @ApiParam({ name: 'receiptId', format: 'uuid' })
  @ApiResponse({
    status: 200,
    description: 'Receipt details including a short-lived download URL.',
  })
  @ApiResponse({ status: 403, description: 'Finance permission required' })
  @ApiResponse({ status: 404, description: 'Receipt not found' })
  async get(
    @Req() req: AuthenticatedRequest,
    @Param('receiptId') receiptId: string
  ): Promise<InvoiceBankReceiptConfirmDto> {
    this.assertConfirmPermission(req);
    assertUuid(receiptId);
    return this.readForStaff(req, () => this.service.get(receiptId));
  }

  @Get(':receiptId/attachment-preview')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  @Header('Referrer-Policy', 'no-referrer')
  @RateLimit({
    namespace: 'admin:invoices:receipt-preview:user',
    scope: 'user',
    limit: 30,
    windowMs: 60_000,
  })
  @ApiOperation({ summary: 'Preview a sealed invoice bank receipt for staff review' })
  @ApiParam({ name: 'receiptId', format: 'uuid' })
  @ApiResponse({
    status: 200,
    description: 'Bounded private PNG preview.',
    content: { 'image/png': { schema: { type: 'string', format: 'binary' } } },
  })
  @ApiResponse({ status: 403, description: 'Finance permission required.' })
  @ApiResponse({ status: 404, description: 'Bank receipt not found.' })
  @ApiResponse({ status: 503, description: 'Preview cannot be generated.' })
  async previewAttachment(@Req() req: AuthenticatedRequest, @Param('receiptId') receiptId: string) {
    this.assertConfirmPermission(req);
    assertUuid(receiptId);
    return this.readForStaff(req, () => this.service.previewAttachment(receiptId));
  }

  @Post(':receiptId/confirm/review')
  @HttpCode(200)
  @ApiOperation({ summary: 'Preview the authoritative invoice bank-receipt confirmation' })
  @ApiParam({ name: 'receiptId', format: 'uuid' })
  @ApiBody({
    required: false,
    schema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        emergencyOverrideReason: {
          type: 'string',
          minLength: 1,
          maxLength: APPROVAL_REVIEW_REASON_MAX_LENGTH,
        },
      },
    },
  })
  async review(
    @Req() req: AuthenticatedRequest,
    @Param('receiptId') receiptId: string,
    @Body() body?: unknown
  ) {
    this.assertConfirmPermission(req);
    assertUuid(receiptId);
    const parsed = receiptReviewCommand.safeParse(body === undefined ? {} : body);
    if (!parsed.success)
      httpError(ErrorCodes.VALIDATION_INPUT_INVALID.code, 'Invalid receipt review');
    const emergencyOverrideReason = readReceiptEmergencyOverrideReason(parsed.data);
    return this.readForStaff(req, () =>
      this.service.review({
        receiptId,
        actorUserId: req.session.userId,
        sessionId: req.session.sessionId,
        csrfToken: req.session.csrfToken,
        ...(emergencyOverrideReason !== undefined ? { emergencyOverrideReason } : {}),
      })
    );
  }

  @Post(':receiptId/confirm')
  @HttpCode(200)
  @RequiresStepUp()
  @ApiOperation({
    summary: 'Confirm an invoice bank receipt',
    description:
      'If the receipt amount is below the dual-approval threshold (or dual approval is disabled), settles min(receipt, remaining) on the linked invoice and credits only the excess to the profile wallet. Amounts at or above the admin-configured threshold park the receipt until a second, different finance staff member confirms.',
  })
  @ApiParam({ name: 'receiptId', format: 'uuid' })
  @ApiBody({
    required: true,
    schema: {
      type: 'object',
      additionalProperties: false,
      required: ['expectedReviewHash'],
      properties: {
        expectedReviewHash: { type: 'string', pattern: '^[a-f0-9]{64}$' },
        emergencyOverrideReason: {
          type: 'string',
          minLength: 1,
          maxLength: APPROVAL_REVIEW_REASON_MAX_LENGTH,
          description:
            'Confirm one pending receipt approval without a second reviewer. Requires admin:financial:emergency-override and recent step-up. Reason, audit and immediate finance alerts commit atomically with settlement.',
        },
      },
    },
  })
  @ApiResponse({
    status: 200,
    description:
      'Receipt confirmed, or parked in UnderReview awaiting a second finance staff confirmation.',
  })
  @ApiResponse({ status: 403, description: 'Permission or step-up required' })
  @ApiResponse({ status: 404, description: 'Receipt not found' })
  @ApiResponse({ status: 409, description: 'Receipt is not awaiting confirmation' })
  async confirm(
    @Req() req: AuthenticatedRequest,
    @Param('receiptId') receiptId: string,
    @Body() body?: unknown
  ): Promise<InvoiceBankReceiptConfirmDto> {
    this.assertConfirmPermission(req);
    assertUuid(receiptId);
    const parsed = receiptConfirmationCommand.safeParse(body);
    if (!parsed.success)
      httpError(ErrorCodes.VALIDATION_PARSE_ZOD.code, 'Invalid receipt review confirmation');
    const emergencyOverrideReason = readReceiptEmergencyOverrideReason(parsed.data);
    const correlationId = this.correlationId.getCorrelationId();
    return this.service.confirm({
      receiptId,
      expectedReviewHash: parsed.data.expectedReviewHash,
      actorUserId: req.session.userId,
      ...(emergencyOverrideReason !== undefined ? { emergencyOverrideReason } : {}),
      sessionId: req.session.sessionId,
      csrfToken: req.session.csrfToken,
      ip: requestIp(req),
      ...(correlationId ? { correlationId } : {}),
    });
  }

  @Post(':receiptId/reject')
  @HttpCode(200)
  @RequiresStepUp()
  @ApiOperation({
    summary: 'Reject an invoice bank receipt with a customer-visible reason',
    description:
      'Marks the receipt Rejected, stores the reason, and notifies the customer. Never changes invoice paid amount or wallet balance.',
  })
  @ApiParam({ name: 'receiptId', format: 'uuid' })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['reason'],
      additionalProperties: false,
      properties: {
        reason: {
          type: 'string',
          minLength: 1,
          maxLength: BANK_RECEIPT_REJECT_REASON_MAX_LENGTH,
          description: 'Customer-visible rejection reason',
          example: 'Payer name does not match the profile',
        },
      },
    },
  })
  @ApiResponse({
    status: 200,
    description: 'Receipt rejected; customer notified; balances unchanged.',
  })
  @ApiResponse({ status: 400, description: 'Reason missing or invalid' })
  @ApiResponse({ status: 403, description: 'Permission or step-up required' })
  @ApiResponse({ status: 404, description: 'Receipt not found' })
  @ApiResponse({ status: 409, description: 'Receipt is not awaiting review' })
  async reject(
    @Req() req: AuthenticatedRequest,
    @Param('receiptId') receiptId: string,
    @Body() body: Record<string, unknown>
  ): Promise<InvoiceBankReceiptConfirmDto> {
    this.assertConfirmPermission(req);
    assertUuid(receiptId);
    const correlationId = this.correlationId.getCorrelationId();
    return this.service.reject({
      receiptId,
      raw: body,
      actorUserId: req.session.userId,
      sessionId: req.session.sessionId,
      csrfToken: req.session.csrfToken,
      ip: requestIp(req),
      ...(correlationId ? { correlationId } : {}),
    });
  }
}
