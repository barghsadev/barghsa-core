import { ReceiptQueueQuerySchema, type ReceiptQueuePage } from '../common/receipt-queue-query.js';
import {
  readReceiptEmergencyOverrideReason,
  RECEIPT_EMERGENCY_OVERRIDE_PERMISSION,
} from './receipt-emergency-override.js';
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
import { ErrorCodes } from '@barghsa/shared/errors';
import { InputFieldException } from '../common/input-field.exception.js';
import {
  BANK_RECEIPT_CONFIRM_PERMISSION,
  BANK_RECEIPT_REJECT_REASON_MAX_LENGTH,
  APPROVAL_REVIEW_REASON_MAX_LENGTH,
  parseOptionalInvoiceId,
} from '@barghsa/shared/finance';
import { SessionAuthGuard, type AuthenticatedRequest } from '../session/session.guard.js';
import { StepUpGuard, RequiresStepUp } from '../session/step-up.guard.js';
import { CorrelationIdProvider } from '../common/correlation-id.middleware.js';
import { RateLimit } from '../rate-limit/rate-limit.decorator.js';
import {
  BankReceiptConfirmationService,
  type BankReceiptAllocationPreviewDto,
  type BankReceiptReviewDto,
} from '../wallet/bank-receipt-confirmation.service.js';

function httpError(code: string, message: string, statusCode = 400, details?: unknown): never {
  throw new HttpException(
    { statusCode, error: code, message, ...(details ? { details } : {}) },
    statusCode
  );
}

function requestIp(req: AuthenticatedRequest): string {
  return req.ip ?? req.socket?.remoteAddress ?? 'unknown';
}

function assertUuid(id: string, label = 'transactionId'): void {
  const parsed = z.string().uuid('Expected a UUID').safeParse(id);
  if (!parsed.success) {
    httpError(ErrorCodes.VALIDATION_PARSE_ZOD.code, `Invalid ${label}: expected a UUID`, 400);
  }
}

/**
 * Staff bank-receipt top-up review API (T-04.2.02.04 / S-04.2.02).
 *
 * Finance staff list Pending receipts, inspect the scan, and confirm or
 * reject with a customer-visible reason. Confirm without an invoice
 * credits the full receipt via `WalletService.credit()` and notifies
 * the customer. Confirm with an invoice allocates up to remaining onto
 * the invoice and credits only the excess to the wallet (T-04.2.02.05).
 * Reject never changes posted or reserved balance and notifies the
 * customer with the reason.
 *
 * Security:
 * - Every route requires an authenticated session with the
 *   `admin:finance:wallet:bank-receipt-confirm` capability. Capabilities are read from current database roles.
 * - Confirm and reject require recent step-up verification
 *   (`@RequiresStepUp()`) — payment confirmation is a financial action.
 */
@ApiTags('Admin · Wallet bank receipts')
@ApiBearerAuth()
@UseGuards(SessionAuthGuard, StepUpGuard)
@Controller('api/admin/wallet/bank-receipt-top-ups')
export class BankReceiptConfirmationController {
  constructor(
    private readonly service: BankReceiptConfirmationService,
    private readonly correlationId: CorrelationIdProvider
  ) {}

  private assertConfirmPermission(req: AuthenticatedRequest): void {
    if (!hasStaffPermission(req, BANK_RECEIPT_CONFIRM_PERMISSION)) {
      httpError(
        ErrorCodes.AUTHZ_FORBIDDEN.code,
        `Admin role required (${BANK_RECEIPT_CONFIRM_PERMISSION})`,
        HttpStatus.FORBIDDEN
      );
    }
  }

  private readForStaff<T>(req: AuthenticatedRequest, read: () => Promise<T>): Promise<T> {
    return recheckStaffAuthorityAfter(req.session, BANK_RECEIPT_CONFIRM_PERMISSION, read);
  }

  @Get()
  @ApiOperation({ summary: 'List pending bank-receipt wallet top-ups (staff)' })
  @ApiResponse({
    status: 200,
    description:
      'At most 25 pending receipts in submission order (oldest first by default), with items and a nullable nextCursor. Supply both exact cursor fields to fetch the next page.',
  })
  @ApiResponse({ status: 400, description: 'Invalid or ambiguous receipt queue query' })
  @ApiResponse({ status: 403, description: 'Finance permission required' })
  @ApiQuery({
    name: 'q',
    required: false,
    description:
      'Literal receipt/profile ID, bank name or payer reference substring, up to 120 characters',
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
  ): Promise<ReceiptQueuePage<BankReceiptReviewDto>> {
    this.assertConfirmPermission(req);
    const parsed = ReceiptQueueQuerySchema.safeParse(raw);
    if (!parsed.success)
      httpError(ErrorCodes.VALIDATION_INPUT_INVALID.code, 'Invalid receipt queue query');
    return this.readForStaff(req, () => this.service.listPendingPage(parsed.data));
  }

  @Get(':transactionId/allocation')
  @ApiOperation({
    summary: 'Preview invoice vs wallet split for a bank receipt (staff)',
    description:
      'If the receipt exceeds invoice remaining, the excess is a wallet credit and the invoice is not over-settled.',
  })
  @ApiParam({ name: 'transactionId', format: 'uuid' })
  @ApiResponse({ status: 200, description: 'Allocation preview (invoice remaining vs excess).' })
  @ApiResponse({ status: 400, description: 'invoiceId missing or not a UUID' })
  @ApiResponse({ status: 403, description: 'Finance permission required' })
  @ApiResponse({ status: 404, description: 'Receipt or invoice not found' })
  async allocation(
    @Req() req: AuthenticatedRequest,
    @Param('transactionId') transactionId: string,
    @Query('invoiceId') invoiceId: string
  ): Promise<BankReceiptAllocationPreviewDto> {
    this.assertConfirmPermission(req);
    assertUuid(transactionId);
    const parsed = parseOptionalInvoiceId({ invoiceId });
    if (!parsed.ok || !parsed.invoiceId) {
      throw new InputFieldException(['invoiceId']);
    }
    const authorizedInvoiceId = parsed.invoiceId;
    return this.readForStaff(req, () =>
      this.service.previewAllocation(transactionId, authorizedInvoiceId)
    );
  }

  @Get(':transactionId')
  @ApiOperation({ summary: 'Get a bank-receipt top-up for staff review' })
  @ApiParam({ name: 'transactionId', format: 'uuid' })
  @ApiResponse({
    status: 200,
    description: 'Receipt details including a short-lived download URL.',
  })
  @ApiResponse({ status: 403, description: 'Finance permission required' })
  @ApiResponse({ status: 404, description: 'Receipt not found' })
  async get(
    @Req() req: AuthenticatedRequest,
    @Param('transactionId') transactionId: string
  ): Promise<BankReceiptReviewDto> {
    this.assertConfirmPermission(req);
    assertUuid(transactionId);
    return this.readForStaff(req, async () => ({
      ...(await this.service.get(transactionId)),
      canEmergencyOverride: hasStaffPermission(req, RECEIPT_EMERGENCY_OVERRIDE_PERMISSION),
    }));
  }

  @Get(':transactionId/attachment-preview')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  @Header('Referrer-Policy', 'no-referrer')
  @RateLimit({
    namespace: 'admin:wallet:receipt-preview:user',
    scope: 'user',
    limit: 30,
    windowMs: 60_000,
  })
  @ApiOperation({ summary: 'Preview a sealed wallet bank receipt for staff review' })
  @ApiParam({ name: 'transactionId', format: 'uuid' })
  @ApiResponse({
    status: 200,
    description: 'Bounded private PNG preview.',
    content: { 'image/png': { schema: { type: 'string', format: 'binary' } } },
  })
  @ApiResponse({ status: 403, description: 'Finance permission required.' })
  @ApiResponse({ status: 404, description: 'Bank receipt not found.' })
  @ApiResponse({ status: 503, description: 'Preview cannot be generated.' })
  async previewAttachment(
    @Req() req: AuthenticatedRequest,
    @Param('transactionId') transactionId: string
  ) {
    this.assertConfirmPermission(req);
    assertUuid(transactionId);
    return this.readForStaff(req, () => this.service.previewAttachment(transactionId));
  }

  @Get(':transactionId/review')
  @ApiOperation({
    summary: 'Review the exact receipt allocation and approval conditions before confirmation',
  })
  @ApiParam({ name: 'transactionId', format: 'uuid' })
  @ApiResponse({
    status: 200,
    description: 'Authoritative financial review and confirmation hash.',
  })
  async review(
    @Req() req: AuthenticatedRequest,
    @Param('transactionId') transactionId: string,
    @Query('invoiceId') invoiceId?: string
  ) {
    this.assertConfirmPermission(req);
    assertUuid(transactionId);
    const parsed = parseOptionalInvoiceId({ invoiceId });
    if (!parsed.ok) throw new InputFieldException(['invoiceId']);
    return this.readForStaff(req, () =>
      this.service.review({
        transactionId,
        invoiceId: parsed.invoiceId,
        actorUserId: req.session.userId,
      })
    );
  }

  @Post(':transactionId/confirm')
  @HttpCode(200)
  @RequiresStepUp()
  @ApiOperation({
    summary: 'Confirm a bank-receipt top-up',
    description:
      'Without invoiceId, credits the full amount via WalletService.credit(). With invoiceId, settles min(receipt, remaining) on the invoice and credits only the excess to the wallet with a distinct idempotency key.',
  })
  @ApiParam({ name: 'transactionId', format: 'uuid' })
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
        invoiceId: {
          type: 'string',
          format: 'uuid',
          description:
            'Optional invoice to apply the receipt against. Excess over remaining is credited to the wallet.',
        },
      },
    },
  })
  @ApiResponse({
    status: 200,
    description: 'Receipt confirmed; wallet credited and/or invoice allocated.',
  })
  @ApiResponse({ status: 403, description: 'Permission or step-up required' })
  @ApiResponse({ status: 404, description: 'Receipt not found' })
  @ApiResponse({ status: 409, description: 'Receipt is not awaiting confirmation' })
  async confirm(
    @Req() req: AuthenticatedRequest,
    @Param('transactionId') transactionId: string,
    @Body() body?: Record<string, unknown>
  ): Promise<BankReceiptReviewDto> {
    this.assertConfirmPermission(req);
    assertUuid(transactionId);
    const confirmation = z
      .object({
        expectedReviewHash: z.string().regex(/^[a-f0-9]{64}$/),
        invoiceId: z.string().uuid().nullable().optional(),
        emergencyOverrideReason: z
          .string()
          .trim()
          .min(1)
          .max(APPROVAL_REVIEW_REASON_MAX_LENGTH)
          .optional(),
      })
      .strict()
      .safeParse(body);
    if (!confirmation.success) {
      const fields = confirmation.error.issues.map((issue) =>
        issue.path.length === 1 ? issue.path[0] : undefined
      );
      if (
        fields.length &&
        fields.every((field) => field === 'invoiceId' || field === 'emergencyOverrideReason')
      ) {
        throw new InputFieldException(fields as string[]);
      }
      httpError(
        ErrorCodes.VALIDATION_INPUT_INVALID.code,
        'Valid financial review confirmation required',
        400
      );
    }
    const parsed = parseOptionalInvoiceId(body ?? {});
    if (!parsed.ok) {
      httpError(ErrorCodes.VALIDATION_INPUT_INVALID.code, parsed.message, 400);
    }
    const emergencyOverrideReason = readReceiptEmergencyOverrideReason(body);
    const correlationId = this.correlationId.getCorrelationId();
    return this.service.confirm({
      transactionId,
      expectedReviewHash: confirmation.data.expectedReviewHash,
      actorUserId: req.session.userId,
      ...(emergencyOverrideReason !== undefined ? { emergencyOverrideReason } : {}),
      sessionId: req.session.sessionId,
      csrfToken: req.session.csrfToken,
      ip: requestIp(req),
      invoiceId: parsed.invoiceId,
      ...(correlationId ? { correlationId } : {}),
    });
  }

  @Post(':transactionId/reject')
  @HttpCode(200)
  @RequiresStepUp()
  @ApiOperation({
    summary: 'Reject a bank-receipt top-up with a customer-visible reason',
    description:
      'Marks the Pending ledger row Rejected and notifies the customer. Never credits the wallet.',
  })
  @ApiParam({ name: 'transactionId', format: 'uuid' })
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
  @ApiResponse({ status: 200, description: 'Receipt rejected; balance unchanged.' })
  @ApiResponse({ status: 400, description: 'Reason missing or invalid' })
  @ApiResponse({ status: 403, description: 'Permission or step-up required' })
  @ApiResponse({ status: 404, description: 'Receipt not found' })
  @ApiResponse({ status: 409, description: 'Receipt is not awaiting review' })
  async reject(
    @Req() req: AuthenticatedRequest,
    @Param('transactionId') transactionId: string,
    @Body() body: Record<string, unknown>
  ): Promise<BankReceiptReviewDto> {
    this.assertConfirmPermission(req);
    assertUuid(transactionId);
    const correlationId = this.correlationId.getCorrelationId();
    return this.service.reject({
      transactionId,
      raw: body,
      actorUserId: req.session.userId,
      sessionId: req.session.sessionId,
      csrfToken: req.session.csrfToken,
      ip: requestIp(req),
      ...(correlationId ? { correlationId } : {}),
    });
  }
}
