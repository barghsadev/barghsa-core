import { InputFieldException } from '../common/input-field.exception.js';
import { legacyPage } from '../common/legacy-page.js';
import { privateLogId } from '@barghsa/shared/log-privacy';
import { z } from 'zod';
import { StepUpGuard, RequiresStepUp } from '../session/step-up.guard.js';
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
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiZodBody } from '../openapi/zod-body.decorator.js';
import { ApiBody, ApiOperation, ApiParam, ApiQuery, ApiResponse, ApiTags } from '@nestjs/swagger';
import { VerificationCaseService } from './verification-case.service.js';
import { SessionAuthGuard } from '../session/session.guard.js';
import type { AuthenticatedRequest } from '../session/session.guard.js';
import { ErrorCodes } from '@barghsa/shared/errors';
import { recheckStaffAuthorityAfter } from '../admin/staff-read-authority.js';

// ── DTOs ──────────────────────────────────────────────────────────────

export interface CreateVerificationCaseDto {
  /** The identity field being corrected (e.g. 'first_name', 'last_name', 'national_id', 'legal_name'). */
  fieldName: string;
  /** The current value of the field (may be null if not set). */
  currentValue: string | null;
  /** The requested new value. */
  requestedValue: string;
  /** Optional array of S3 keys / URLs for uploaded evidence documents. */
  evidenceUrls?: string[];
  /** Reason/description for the correction request. */
  reason: string;
  /** Stable key for a retry of the exact reviewed submission. */
  idempotencyKey?: string;
}

export interface ReviewVerificationCaseDto {
  /** Decision: 'Under Review' | 'Approved' | 'Rejected'. */
  decision: 'Under Review' | 'Approved' | 'Rejected';
  /** Reviewer notes (required for Rejected). */
  reviewerNotes?: string;
}

const caseStates = ['Open', 'Under Review', 'Approved', 'Rejected'] as const;
const caseFilters = z.strictObject({
  status: z.enum(caseStates).optional(),
  profileId: z.uuid().optional(),
  createdBy: z.string().min(1).max(255).optional(),
});

function parseCaseFilters(status?: string, profileId?: string, createdBy?: string) {
  const parsed = caseFilters.safeParse({ status, profileId, createdBy });
  if (!parsed.success)
    throw new InputFieldException(parsed.error.issues.map((issue) => String(issue.path[0])));
  return parsed.data;
}

function assertCaseId(field: 'profileId' | 'caseId', value: string) {
  if (!z.uuid().safeParse(value).success) throw new InputFieldException([field]);
}

const createCaseSchema = z
  .object({
    fieldName: z
      .enum(['first_name', 'last_name', 'national_id', 'legal_name', 'national_identifier'])
      .describe('Identity field to correct'),
    currentValue: z.string().max(512).nullable().optional().describe('Current value of the field'),
    requestedValue: z.string().trim().min(1).max(512).describe('New requested value'),
    evidenceUrls: z.array(z.string().max(2048)).min(1).max(5).describe('Evidence document URLs'),
    reason: z.string().trim().min(1).max(1000).describe('Reason for the correction'),
    idempotencyKey: z.string().uuid().optional(),
  })
  .strict();

@ApiTags('CRM Verification Cases')
@Controller('api/crm')
@UseGuards(SessionAuthGuard, StepUpGuard)
export class VerificationCaseController {
  private readonly logger = new Logger(VerificationCaseController.name);

  constructor(private readonly verificationCaseService: VerificationCaseService) {}

  /**
   * POST /api/crm/profiles/:profileId/verification-cases
   *
   * Creates a verification case to correct a verified identity field.
   * Identity fields (firstName, lastName, nationalId, legalName,
   * nationalIdentifier) cannot be directly edited — staff must create
   * a case that a reviewer approves.
   *
   * Permission: admin or staff with crm:edit-identity role.
   * Audit: verification_case_created with case details.
   */
  @Post('profiles/:profileId/verification-cases')
  @RequiresStepUp()
  @HttpCode(201)
  @ApiOperation({ summary: 'Create a verification case for identity field correction' })
  @ApiParam({
    name: 'profileId',
    required: true,
    description: 'UUID of the profile requiring identity correction.',
    type: String,
  })
  @ApiZodBody(createCaseSchema)
  @ApiResponse({ status: 201, description: 'Verification case created' })
  @ApiResponse({ status: 400, description: 'Validation error' })
  @ApiResponse({ status: 401, description: 'Not authenticated' })
  @ApiResponse({ status: 403, description: 'Staff or admin role required' })
  @ApiResponse({ status: 404, description: 'Profile not found' })
  async createCase(
    @Param('profileId') profileId: string,
    @Body() dto: CreateVerificationCaseDto,
    @Req() req: AuthenticatedRequest
  ) {
    const isAdmin = hasStaffPermission(req, 'crm:edit-identity');
    if (!isAdmin) {
      throw new HttpException(
        {
          statusCode: 403,
          error: ErrorCodes.AUTHZ_FORBIDDEN.code,
          message: 'Staff or admin role required',
        },
        403
      );
    }

    assertCaseId('profileId', profileId);
    const parsed = createCaseSchema.safeParse(dto);
    if (!parsed.success)
      throw new HttpException(
        {
          statusCode: 400,
          error: ErrorCodes.VALIDATION_INPUT_INVALID.code,
          message: 'Invalid correction request',
        },
        400
      );

    const result = await this.verificationCaseService.createCase(
      profileId,
      {
        fieldName: parsed.data.fieldName,
        currentValue: parsed.data.currentValue ?? null,
        requestedValue: parsed.data.requestedValue,
        reason: parsed.data.reason,
        ...(parsed.data.idempotencyKey ? { idempotencyKey: parsed.data.idempotencyKey } : {}),
        ...(parsed.data.evidenceUrls ? { evidenceUrls: parsed.data.evidenceUrls } : {}),
      },
      req.session,
      req.ip ?? 'unknown'
    );

    if (!result) {
      throw new HttpException(
        {
          statusCode: 404,
          error: ErrorCodes.NOT_FOUND_RESOURCE.code,
          message: 'Profile not found',
        },
        404
      );
    }

    if ('error' in result) {
      throw new HttpException(
        { statusCode: 400, error: ErrorCodes.VALIDATION_INPUT_INVALID.code, message: result.error },
        400
      );
    }

    this.logger.debug(
      `Verification case created: id=${result.id}, profileId=${privateLogId('profile', profileId)}, actor=${privateLogId('actor', req.session.userId)}`
    );
    return result;
  }

  /**
   * GET /api/crm/verification-cases
   *
   * Lists verification cases. Defaults to all Open cases for the review queue.
   * Supports filtering by status, profile, creator.
   *
   * Permission: admin or staff with appropriate CRM role.
   */
  @Get('verification-cases')
  @HttpCode(200)
  @ApiOperation({ summary: 'List verification cases (review queue)' })
  @ApiQuery({ name: 'status', required: false, description: 'Filter by case status', type: String })
  @ApiQuery({ name: 'profileId', required: false, description: 'Filter by profile', type: String })
  @ApiQuery({ name: 'createdBy', required: false, description: 'Filter by creator', type: String })
  @ApiQuery({
    name: 'limit',
    required: false,
    description: 'Max results (default 20)',
    type: Number,
  })
  @ApiQuery({
    name: 'offset',
    required: false,
    description: 'Pagination offset (default 0)',
    type: Number,
  })
  @ApiResponse({ status: 200, description: 'List of verification cases' })
  @ApiResponse({ status: 401, description: 'Not authenticated' })
  @ApiResponse({ status: 403, description: 'Staff or admin role required' })
  async listCases(
    @Req() req: AuthenticatedRequest,
    @Query('status') status?: string,
    @Query('profileId') profileId?: string,
    @Query('createdBy') createdBy?: string,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string
  ) {
    const isAdmin = hasStaffPermission(req, 'verification:read');
    if (!isAdmin) {
      throw new HttpException(
        {
          statusCode: 403,
          error: ErrorCodes.AUTHZ_FORBIDDEN.code,
          message: 'Staff or admin role required',
        },
        403
      );
    }

    const result = await recheckStaffAuthorityAfter(req.session, 'verification:read', () =>
      this.verificationCaseService.listCases({
        ...parseCaseFilters(status, profileId, createdBy),
        limit: 20,
        offset: 0,
        ...legacyPage(limit, offset, 100),
      })
    );

    return {
      ...result,
      viewer: {
        userId: req.session.userId,
        canCreate: hasStaffPermission(req, 'crm:edit-identity'),
        canReview: hasStaffPermission(req, 'crm:verify'),
      },
    };
  }

  /**
   * GET /api/crm/profiles/:profileId/verification-cases
   *
   * Lists verification cases for a specific profile.
   *
   * Permission: admin or staff with appropriate CRM role.
   */
  @Get('profiles/:profileId/verification-cases')
  @HttpCode(200)
  @ApiOperation({ summary: 'List verification cases for a profile' })
  @ApiParam({ name: 'profileId', required: true, description: 'UUID of the profile', type: String })
  @ApiQuery({ name: 'status', required: false, description: 'Filter by case status', type: String })
  @ApiQuery({
    name: 'limit',
    required: false,
    description: 'Max results (default 20)',
    type: Number,
  })
  @ApiQuery({
    name: 'offset',
    required: false,
    description: 'Pagination offset (default 0)',
    type: Number,
  })
  @ApiResponse({ status: 200, description: 'List of verification cases for the profile' })
  @ApiResponse({ status: 401, description: 'Not authenticated' })
  @ApiResponse({ status: 403, description: 'Staff or admin role required' })
  async listProfileCases(
    @Param('profileId') profileId: string,
    @Req() req: AuthenticatedRequest,
    @Query('status') status?: string,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string
  ) {
    const isAdmin = hasStaffPermission(req, 'verification:read');
    if (!isAdmin) {
      throw new HttpException(
        {
          statusCode: 403,
          error: ErrorCodes.AUTHZ_FORBIDDEN.code,
          message: 'Staff or admin role required',
        },
        403
      );
    }

    const result = await recheckStaffAuthorityAfter(req.session, 'verification:read', () =>
      this.verificationCaseService.listCases({
        ...parseCaseFilters(status, profileId),
        limit: 20,
        offset: 0,
        ...legacyPage(limit, offset, 100),
      })
    );

    return {
      ...result,
      viewer: {
        userId: req.session.userId,
        canCreate: hasStaffPermission(req, 'crm:edit-identity'),
        canReview: hasStaffPermission(req, 'crm:verify'),
      },
    };
  }

  /**
   * GET /api/crm/verification-cases/:caseId
   *
   * Returns full detail of a single verification case, including evidence.
   *
   * Permission: admin or staff with appropriate CRM role.
   */
  @Get('verification-cases/:caseId')
  @HttpCode(200)
  @ApiOperation({ summary: 'Get verification case detail' })
  @ApiParam({
    name: 'caseId',
    required: true,
    description: 'UUID of the verification case',
    type: String,
  })
  @ApiResponse({ status: 200, description: 'Verification case detail' })
  @ApiResponse({ status: 401, description: 'Not authenticated' })
  @ApiResponse({ status: 403, description: 'Staff or admin role required' })
  @ApiResponse({ status: 404, description: 'Case not found' })
  async getCase(@Param('caseId') caseId: string, @Req() req: AuthenticatedRequest) {
    const isAdmin = hasStaffPermission(req, 'verification:read');
    if (!isAdmin) {
      throw new HttpException(
        {
          statusCode: 403,
          error: ErrorCodes.AUTHZ_FORBIDDEN.code,
          message: 'Staff or admin role required',
        },
        403
      );
    }

    assertCaseId('caseId', caseId);
    const result = await recheckStaffAuthorityAfter(req.session, 'verification:read', () =>
      this.verificationCaseService.getCase(caseId)
    );

    if (!result) {
      throw new HttpException(
        {
          statusCode: 404,
          error: ErrorCodes.NOT_FOUND_RESOURCE.code,
          message: 'Verification case not found',
        },
        404
      );
    }

    if ('error' in result) {
      throw new HttpException(
        { statusCode: 400, error: ErrorCodes.VALIDATION_INPUT_INVALID.code, message: result.error },
        400
      );
    }

    return {
      ...result,
      viewer: { userId: req.session.userId, canReview: hasStaffPermission(req, 'crm:verify') },
    };
  }

  /**
   * PUT /api/crm/verification-cases/:caseId/status
   *
   * Reviews a verification case: moves to Under Review, Approves, or Rejects.
   * Approved cases automatically update the profile identity field with
   * before/after audit recording.
   *
   * Permission: admin or staff with crm:verify role (reviewer).
   * Audit: verification_case_reviewed with decision, notes, before/after values.
   */
  @Put('verification-cases/:caseId/status')
  @RequiresStepUp()
  @HttpCode(200)
  @ApiOperation({ summary: 'Review a verification case (approve/reject/under-review)' })
  @ApiParam({
    name: 'caseId',
    required: true,
    description: 'UUID of the verification case',
    type: String,
  })
  @ApiBody({
    schema: {
      type: 'object',
      additionalProperties: false,
      required: ['decision'],
      properties: {
        decision: {
          type: 'string',
          enum: ['Under Review', 'Approved', 'Rejected'],
          description: 'Review decision',
        },
        reviewerNotes: {
          type: 'string',
          maxLength: 1000,
          description: 'Notes from the reviewer (required for Rejected)',
        },
      },
    },
  })
  @ApiResponse({ status: 200, description: 'Case status updated' })
  @ApiResponse({ status: 400, description: 'Invalid state transition or missing notes' })
  @ApiResponse({ status: 401, description: 'Not authenticated' })
  @ApiResponse({ status: 403, description: 'Staff or admin role required' })
  @ApiResponse({ status: 404, description: 'Case not found' })
  @ApiResponse({ status: 409, description: 'Invalid state transition (terminal case)' })
  async reviewCase(
    @Param('caseId') caseId: string,
    @Body() dto: ReviewVerificationCaseDto,
    @Req() req: AuthenticatedRequest
  ) {
    const isAdmin = hasStaffPermission(req, 'crm:verify');
    if (!isAdmin) {
      throw new HttpException(
        {
          statusCode: 403,
          error: ErrorCodes.AUTHZ_FORBIDDEN.code,
          message: 'Staff or admin role required',
        },
        403
      );
    }

    assertCaseId('caseId', caseId);
    const parsed = z
      .object({
        decision: z.enum(['Under Review', 'Approved', 'Rejected']),
        reviewerNotes: z.string().trim().max(1000).optional(),
      })
      .strict()
      .safeParse(dto);
    if (!parsed.success)
      throw new HttpException(
        {
          statusCode: 400,
          error: ErrorCodes.VALIDATION_INPUT_INVALID.code,
          message: 'Invalid correction decision',
        },
        400
      );

    const result = await this.verificationCaseService.reviewCase(
      caseId,
      {
        decision: parsed.data.decision,
        ...(parsed.data.reviewerNotes !== undefined
          ? { reviewerNotes: parsed.data.reviewerNotes }
          : {}),
      },
      req.session,
      req.ip ?? 'unknown'
    );

    if (!result) {
      throw new HttpException(
        {
          statusCode: 404,
          error: ErrorCodes.NOT_FOUND_RESOURCE.code,
          message: 'Verification case not found',
        },
        404
      );
    }

    if ('error' in result) {
      // Use 409 for invalid state transitions, 400 for validation
      const httpStatus = result.error.toLowerCase().includes('transition') ? 409 : 400;
      throw new HttpException(
        {
          statusCode: httpStatus,
          error:
            httpStatus === 409
              ? ErrorCodes.CONFLICT_STATE.code
              : ErrorCodes.VALIDATION_INPUT_INVALID.code,
          message: result.error,
        },
        httpStatus
      );
    }

    this.logger.debug(
      `Verification case ${caseId} reviewed: → ${dto.decision}, reviewer=${privateLogId('actor', req.session.userId)}`
    );

    return result;
  }
}
