import { offsetPaginationQuerySchema } from '@barghsa/shared/pagination';
import { privateLogId } from '@barghsa/shared/log-privacy';
import { StepUpGuard, RequiresStepUp } from '../session/step-up.guard.js';
import { recheckStaffAuthorityAfter } from './staff-read-authority.js';
import { hasStaffPermission } from '../session/staff-permissions.js';
import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpException,
  Logger,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBody, ApiOperation, ApiParam, ApiQuery, ApiResponse, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { SessionAuthGuard } from '../session/session.guard.js';
import type { AuthenticatedRequest } from '../session/session.guard.js';
import { ErrorCodes } from '@barghsa/shared/errors';
import { InputFieldException } from '../common/input-field.exception.js';
import { assertEmptyCommandBody } from '../common/empty-command-body.js';
import {
  DualApprovalService,
  DUAL_APPROVAL_ACTION_TYPES,
  type ApprovalRequestDto,
} from './dual-approval.service.js';
import { APPROVAL_BOUNDS, APPROVAL_REVIEW_REASON_MAX_LENGTH } from '@barghsa/shared/finance';

/** Zod schema for the reject-request body (reason is mandatory). */
export const RejectApprovalRequestSchema = z.strictObject({
  reason: z.string().trim().min(1).max(APPROVAL_REVIEW_REASON_MAX_LENGTH),
});

/** Human-readable labels for the supported queue statuses. */
const approvalPage = offsetPaginationQuerySchema(200);
const QUEUE_STATUSES = ['pending', 'approved', 'rejected'] as const;

/**
 * Dual-approval workflow controller (S-09.07, T-09.07.02).
 *
 * Admin surface for the approval-request lifecycle:
 *
 * - `POST /api/admin/approval-requests` — initiate a request (only for
 *   actions meeting or exceeding the configured threshold, T-09.07.01);
 * - `GET /api/admin/approval-requests` — queue view (default: pending);
 * - `POST /api/admin/approval-requests/:id/approve` — second-user approval;
 * - `POST /api/admin/approval-requests/:id/reject` — second-user rejection
 *   with a mandatory reason.
 *
 * The whole surface is gated by the S-09.07 capability
 * `admin:financial:edit`. Capabilities are read from current database roles.
 */
@ApiTags('Admin')
@Controller('api/admin/approval-requests')
@UseGuards(SessionAuthGuard, StepUpGuard)
export class DualApprovalController {
  private readonly logger = new Logger(DualApprovalController.name);

  constructor(private readonly dualApprovalService: DualApprovalService) {}

  /**
   * Permission gate for the S-09.07 dual-approval surface.
   *
   * Checks `admin:financial:edit` against current database roles.
   */
  private assertFinancialEditPermission(req: AuthenticatedRequest): void {
    if (!hasStaffPermission(req, 'admin:financial:edit')) {
      this.logger.warn(
        `Non-admin user ${privateLogId('actor', req.session.userId)} attempted to access the dual-approval surface`
      );
      throw new HttpException(
        {
          statusCode: 403,
          error: ErrorCodes.AUTHZ_FORBIDDEN.code,
          message: 'Admin role required for dual-approval management',
        },
        403
      );
    }
  }

  /**
   * POST /api/admin/approval-requests
   *
   * Initiate a dual-approval request for a financial action that meets or exceeds
   * the configured threshold. If dual approval is disabled or the amount
   * is below the threshold, the request is rejected (400) — the
   * workflow can never be triggered for below-threshold actions.
   */
  @Post()
  @RequiresStepUp()
  @HttpCode(201)
  @ApiOperation({ summary: 'Initiate a dual-approval request (S-09.07)' })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['action_type', 'amount_irr', 'reason'],
      additionalProperties: false,
      properties: {
        action_type: {
          type: 'string',
          enum: [...DUAL_APPROVAL_ACTION_TYPES],
          description: 'Financial action subject to dual approval',
        },
        amount_irr: {
          type: 'integer',
          minimum: 1,
          maximum: Number.MAX_SAFE_INTEGER,
          description: 'IRR amount of the action (must meet or exceed the configured threshold)',
        },
        reason: {
          type: 'string',
          minLength: 1,
          maxLength: APPROVAL_BOUNDS.reasonMaxLength,
          description: 'Reason for the financial action',
        },
        details: { type: 'object', description: 'Optional transaction details' },
      },
    },
  })
  @ApiResponse({ status: 201, description: 'Approval request created', type: Object })
  @ApiResponse({ status: 400, description: 'Invalid payload or amount below threshold' })
  @ApiResponse({ status: 401, description: 'Not authenticated' })
  @ApiResponse({ status: 403, description: 'Admin role required' })
  async createApprovalRequest(
    @Body() rawBody: unknown,
    @Req() req: AuthenticatedRequest
  ): Promise<ApprovalRequestDto> {
    this.assertFinancialEditPermission(req);
    const ip = req.ip ?? req.socket?.remoteAddress ?? 'unknown';
    return this.dualApprovalService.createApprovalRequest(rawBody, req.session, ip);
  }

  /**
   * GET /api/admin/approval-requests?status=pending&limit=50&offset=0
   *
   * Queue view for approval requests, most recent first. Defaults to the
   * pending queue; pass an explicit status to inspect the history.
   */
  @Get()
  @ApiOperation({ summary: 'List approval requests (queue view)' })
  @ApiQuery({ name: 'status', required: false, enum: QUEUE_STATUSES })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  @ApiQuery({ name: 'offset', required: false, type: Number })
  @ApiResponse({ status: 200, description: 'List of approval requests', type: [Object] })
  @ApiResponse({ status: 401, description: 'Not authenticated' })
  @ApiResponse({ status: 403, description: 'Admin role required' })
  async listApprovalRequests(
    @Query('status') status: string | undefined,
    @Query('limit') limit: string | undefined,
    @Query('offset') offset: string | undefined,
    @Req() req: AuthenticatedRequest
  ): Promise<ApprovalRequestDto[]> {
    this.assertFinancialEditPermission(req);
    const options: Parameters<DualApprovalService['listApprovalRequests']>[0] = {};
    if (status !== undefined) {
      options.status = status as NonNullable<typeof options.status>;
    }
    const parsed = approvalPage.safeParse({ limit, offset });
    if (!parsed.success)
      throw new InputFieldException(parsed.error.issues.map((issue) => String(issue.path[0])));
    if (parsed.data.limit !== undefined) options.limit = parsed.data.limit;
    if (parsed.data.offset !== undefined) options.offset = parsed.data.offset;
    return recheckStaffAuthorityAfter(req.session, 'admin:financial:edit', () =>
      this.dualApprovalService.listApprovalRequests(options)
    );
  }

  @Get(':id')
  @ApiOperation({ summary: 'Read one approval request for a direct staff handoff' })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiResponse({ status: 200, description: 'Approval request', type: Object })
  @ApiResponse({ status: 403, description: 'Financial permission required' })
  @ApiResponse({ status: 404, description: 'Request not found' })
  async getApprovalRequest(
    @Param('id') id: string,
    @Req() req: AuthenticatedRequest
  ): Promise<ApprovalRequestDto> {
    this.assertFinancialEditPermission(req);
    if (!z.string().uuid().safeParse(id).success)
      throw new HttpException({ error: ErrorCodes.VALIDATION_INPUT_INVALID.code }, 400);
    return recheckStaffAuthorityAfter(req.session, 'admin:financial:edit', () =>
      this.dualApprovalService.getRequestDto(id)
    );
  }

  /**
   * POST /api/admin/approval-requests/:id/approve
   *
   * Approve a pending request. The reviewer must be a different user from
   * the initiator. Repeated resolution attempts are rejected (409).
   */
  @Post(':id/approve')
  @RequiresStepUp()
  @HttpCode(200)
  @ApiOperation({ summary: 'Approve a pending dual-approval request' })
  @ApiParam({ name: 'id', description: 'Approval request ID' })
  @ApiBody({ required: false, schema: { type: 'object', additionalProperties: false } })
  @ApiResponse({ status: 200, description: 'Request approved', type: Object })
  @ApiResponse({ status: 400, description: 'Unexpected request body' })
  @ApiResponse({ status: 401, description: 'Not authenticated' })
  @ApiResponse({ status: 403, description: 'Admin role required or self-approval attempt' })
  @ApiResponse({ status: 404, description: 'Request not found' })
  @ApiResponse({ status: 409, description: 'Request already resolved' })
  async approveApprovalRequest(
    @Param('id') id: string,
    @Req() req: AuthenticatedRequest,
    @Body() body?: unknown
  ): Promise<ApprovalRequestDto> {
    this.assertFinancialEditPermission(req);
    assertEmptyCommandBody(body);
    const ip = req.ip ?? req.socket?.remoteAddress ?? 'unknown';
    return this.dualApprovalService.approveApprovalRequest(id, req.session, ip);
  }

  /**
   * POST /api/admin/approval-requests/:id/reject
   *
   * Reject a pending request with a mandatory reason. The reviewer must be a
   * different user from the initiator.
   */
  @Post(':id/reject')
  @RequiresStepUp()
  @HttpCode(200)
  @ApiOperation({ summary: 'Reject a pending dual-approval request (reason required)' })
  @ApiParam({ name: 'id', description: 'Approval request ID' })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['reason'],
      additionalProperties: false,
      properties: {
        reason: {
          type: 'string',
          minLength: 1,
          maxLength: APPROVAL_REVIEW_REASON_MAX_LENGTH,
          description: 'Reason for the rejection (mandatory)',
        },
      },
    },
  })
  @ApiResponse({ status: 200, description: 'Request rejected', type: Object })
  @ApiResponse({ status: 400, description: 'Missing reason or invalid payload' })
  @ApiResponse({ status: 401, description: 'Not authenticated' })
  @ApiResponse({ status: 403, description: 'Admin role required or self-approval attempt' })
  @ApiResponse({ status: 404, description: 'Request not found' })
  @ApiResponse({ status: 409, description: 'Request already resolved' })
  async rejectApprovalRequest(
    @Param('id') id: string,
    @Body() rawBody: unknown,
    @Req() req: AuthenticatedRequest
  ): Promise<ApprovalRequestDto> {
    this.assertFinancialEditPermission(req);

    const parsed = RejectApprovalRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      if (
        rawBody !== null &&
        typeof rawBody === 'object' &&
        !Array.isArray(rawBody) &&
        Object.keys(rawBody).every((field) => field === 'reason') &&
        parsed.error.issues.every((issue) => issue.path.length === 1 && issue.path[0] === 'reason')
      )
        throw new InputFieldException(['reason']);
      throw new HttpException(
        {
          statusCode: 400,
          error: ErrorCodes.VALIDATION_INPUT_INVALID.code,
          message: 'reason is required when rejecting an approval request',
        },
        400
      );
    }

    const ip = req.ip ?? req.socket?.remoteAddress ?? 'unknown';
    return this.dualApprovalService.rejectApprovalRequest(id, req.session, ip, parsed.data.reason);
  }
}
