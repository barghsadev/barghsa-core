import { privateLogId } from '@barghsa/shared/log-privacy';
import {
  VERIFICATION_DOCUMENT_TYPES,
  type VerificationDocumentType,
} from '@barghsa/shared/verification';
import { InputFieldException } from '../common/input-field.exception.js';
import {
  crmLegalChangesSchema,
  crmLegalEditSchema,
  type CrmLegalEdit,
} from './crm-profile-legal.js';
import type { SchemaObject } from '@nestjs/swagger';
import { crmAddressEditSchema, type CrmAddressEdit } from './crm-profile-address.js';
import { z } from 'zod';
import { StepUpGuard, RequiresStepUp } from '../session/step-up.guard.js';
import { hasStaffPermission } from '../session/staff-permissions.js';
import {
  Body,
  Controller,
  Delete,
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
import { ApiBody, ApiOperation, ApiParam, ApiQuery, ApiResponse, ApiTags } from '@nestjs/swagger';
import { CrmV2Service } from './crm-v2.service.js';
import { SessionAuthGuard } from '../session/session.guard.js';
import type { AuthenticatedRequest } from '../session/session.guard.js';
import { ErrorCodes } from '@barghsa/shared/errors';
import { recheckStaffAuthorityAfter } from '../admin/staff-read-authority.js';

const crmReadPermissions = (includeCorrections: boolean) =>
  includeCorrections ? (['crm:read', 'verification:read'] as const) : 'crm:read';

/**
 * DTO for updating a CRM profile's editable fields.
 * Identity fields (firstName, lastName, nationalId) are blocked for
 * direct editing — they require a verification case (T-05.02.05).
 * Legal name and national identifier also require a verification case.
 */
export interface UpdateProfileDto {
  address?: CrmAddressEdit;
  legal?: CrmLegalEdit;
  title?: string | null;
  /** Profile contact details; never verified account sign-in destinations. */
  email?: string | null;
  mobile?: string | null;
}

/**
 * DTO for profile verification actions.
 */
export interface VerifyProfileDto {
  evidence?: { type: VerificationDocumentType; key: string }[];
  overrideReason?: string;
  /** The verification action to perform. */
  action: string;
  /** Reason for the action (required for unverify/reverify). */
  reason?: string;
}

/**
 * DTO for forcing a password change on a user.
 */
export interface ForcePasswordChangeDto {
  /** Reason for forcing the password change. */
  reason: string;
}

/**
 * DTO for expiring all sessions for a user.
 */
export interface ExpireSessionsDto {
  /** Reason for expiring sessions. */
  reason: string;
}

/**
 * DTO for deleting a CRM profile.
 */
export interface DeleteProfileDto {
  /** Reason for the profile deletion. */
  reason: string;
}

@ApiTags('CRM V2')
@Controller('api/crm')
@UseGuards(SessionAuthGuard, StepUpGuard)
export class CrmV2Controller {
  private readonly logger = new Logger(CrmV2Controller.name);

  constructor(private readonly crmV2Service: CrmV2Service) {}

  /**
   * GET /api/crm/profiles/:profileId
   *
   * Returns a comprehensive profile detail view for CRM staff, including
   * profile fields, user info, verification state, session metadata
   * (count, last active), sibling profiles, and associated addresses.
   *
   * Permission: admin (crm:read) role required.
   */
  @Get('profiles/:profileId')
  @HttpCode(200)
  @ApiOperation({ summary: 'Get full profile detail for CRM staff' })
  @ApiParam({
    name: 'profileId',
    required: true,
    description: 'UUID of the profile to retrieve.',
    type: String,
  })
  @ApiResponse({
    status: 200,
    description: 'Comprehensive profile detail.',
    schema: {
      type: 'object',
      properties: {
        profile: { type: 'object' },
        user: { type: 'object' },
        legalInfo: { type: 'object', nullable: true },
        addresses: { type: 'array', items: { type: 'object' } },
        sessions: {
          type: 'object',
          properties: {
            count: { type: 'integer' },
            lastActive: { type: 'string', nullable: true },
            entries: { type: 'array', items: { type: 'object' } },
          },
        },
        siblingProfiles: { type: 'array', items: { type: 'object' } },
        agentRelationships: {
          type: 'object',
          description: 'Memberships and invitations with a nextCursor for older records',
        },
        verificationHistory: {
          type: 'object',
          description: 'Verification events with a nextCursor for older records',
        },
      },
    },
  })
  @ApiResponse({ status: 401, description: 'Not authenticated' })
  @ApiResponse({ status: 403, description: 'Staff or admin role required' })
  @ApiResponse({ status: 404, description: 'Profile not found' })
  async getProfileDetail(@Param('profileId') profileId: string, @Req() req: AuthenticatedRequest) {
    const isAdmin = hasStaffPermission(req, 'crm:read');

    if (!isAdmin) {
      this.logger.warn(
        `Non-admin user ${privateLogId('actor', req.session.userId)} attempted to access CRM profile detail`
      );
      throw new HttpException(
        {
          statusCode: 403,
          error: ErrorCodes.AUTHZ_FORBIDDEN.code,
          message: 'Staff or admin role required',
        },
        403
      );
    }

    const canReadCorrections = hasStaffPermission(req, 'verification:read');
    const result = await recheckStaffAuthorityAfter(
      req.session,
      crmReadPermissions(canReadCorrections),
      () => this.crmV2Service.getProfileDetail(profileId, canReadCorrections)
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

    this.logger.debug(
      `CRM profile detail: profileId=${privateLogId('profile', profileId)}, userId=${privateLogId('actor', result.user.userId)}, ` +
        `status=${result.profile.status}, sessions=${result.sessions.count}`
    );

    return {
      ...result,
      viewerPermissions: {
        canReadDocuments: canReadCorrections,
        canEdit: hasStaffPermission(req, 'crm:edit'),
        canEditIdentity: hasStaffPermission(req, 'crm:edit-identity'),
        canVerify: hasStaffPermission(req, 'crm:verify'),
        canOverrideVerification:
          hasStaffPermission(req, 'crm:verify') && hasStaffPermission(req, 'admin:config:write'),
        canManageUser: hasStaffPermission(req, 'admin:users:edit'),
      },
    };
  }

  @Get('profiles/:profileId/records/:kind')
  @ApiOperation({ summary: 'Page through CRM profile agent or verification records' })
  @ApiParam({ name: 'profileId', schema: { type: 'string', format: 'uuid' } })
  @ApiParam({ name: 'kind', enum: ['agents', 'verification'] })
  @ApiQuery({
    name: 'cursor',
    required: false,
    type: String,
    description: 'Opaque nextCursor from the preceding page for this profile and kind',
  })
  @ApiResponse({
    status: 200,
    description: 'Items and nextCursor; records remain scoped to the selected profile',
    schema: {
      type: 'object',
      required: ['items', 'nextCursor'],
      properties: {
        items: { type: 'array', items: { type: 'object' }, maxItems: 20 },
        nextCursor: { type: 'string', nullable: true },
        canReadCorrections: {
          type: 'boolean',
          description: 'Current correction-history access, returned for verification pages',
        },
      },
    },
  })
  async getProfileRecords(
    @Param('profileId') profileId: string,
    @Param('kind') kind: string,
    @Query() query: unknown,
    @Req() req: AuthenticatedRequest
  ) {
    if (!hasStaffPermission(req, 'crm:read'))
      throw new HttpException({ error: ErrorCodes.AUTHZ_FORBIDDEN.code }, 403);
    const params = z
      .object({ profileId: z.string().uuid(), kind: z.enum(['agents', 'verification']) })
      .safeParse({ profileId, kind });
    const page = z
      .object({ cursor: z.string().min(1).max(2048).optional() })
      .strict()
      .safeParse(query);
    if (!params.success || !page.success)
      throw new HttpException({ error: ErrorCodes.VALIDATION_INPUT_INVALID.code }, 400);
    const canReadCorrections =
      params.data.kind === 'verification' && hasStaffPermission(req, 'verification:read');
    const result = await recheckStaffAuthorityAfter(
      req.session,
      crmReadPermissions(canReadCorrections),
      () =>
        this.crmV2Service.getProfileRecords(
          params.data.profileId,
          params.data.kind,
          page.data.cursor,
          canReadCorrections
        )
    );
    if (!result) throw new HttpException({ error: ErrorCodes.NOT_FOUND_RESOURCE.code }, 404);
    return params.data.kind === 'verification' ? { ...result, canReadCorrections } : result;
  }

  /**
   * PUT /api/crm/profiles/:profileId
   *
   * Updates editable fields on a CRM profile. Identity fields (firstName,
   * lastName, nationalId), legal name and national identifier are blocked for direct
   * editing — they require a verification case (T-05.02.05).
   *
   * The crm:edit capability is resolved from current database roles.
   *
   * Audit: profile_updated with before/after diff.
   * Permission: admin or staff with crm:edit role required.
   */
  @Put('profiles/:profileId')
  @RequiresStepUp()
  @HttpCode(200)
  @ApiOperation({ summary: 'Update editable profile fields (staff)' })
  @ApiParam({
    name: 'profileId',
    required: true,
    description: 'UUID of the profile to update.',
    type: String,
  })
  @ApiBody({
    schema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        legal: z.toJSONSchema(crmLegalEditSchema, {
          target: 'openapi-3.0',
          io: 'input',
        }) as SchemaObject,
        address: {
          type: 'object',
          required: [
            'id',
            'expectedUpdatedAt',
            'provinceId',
            'cityId',
            'fullAddress',
            'postalCode',
          ],
          additionalProperties: false,
          properties: {
            id: { type: 'string', format: 'uuid' },
            expectedUpdatedAt: {
              type: 'string',
              format: 'date-time',
              description:
                'Exact six-digit fractional timestamp from the CRM address row; stale edits return 409',
            },
            provinceId: { type: 'string', format: 'uuid' },
            cityId: { type: 'string', format: 'uuid' },
            fullAddress: { type: 'string', minLength: 1, maxLength: 500 },
            postalCode: { type: 'string', pattern: '^[1-9][0-9]{9}$' },
          },
        },
        title: { type: 'string', nullable: true, maxLength: 256, description: 'Profile title' },
        email: {
          type: 'string',
          nullable: true,
          maxLength: 254,
          description: 'Profile contact email; does not change account sign-in',
        },
        mobile: {
          type: 'string',
          nullable: true,
          maxLength: 32,
          description: 'Profile contact mobile; does not change account sign-in',
        },
      },
    },
  })
  @ApiResponse({ status: 200, description: 'Profile updated successfully' })
  @ApiResponse({ status: 400, description: 'Validation error — identity fields blocked' })
  @ApiResponse({ status: 401, description: 'Not authenticated' })
  @ApiResponse({ status: 403, description: 'Staff or admin role required' })
  @ApiResponse({ status: 404, description: 'Profile not found' })
  async updateProfile(
    @Param('profileId') profileId: string,
    @Body() dto: UpdateProfileDto,
    @Req() req: AuthenticatedRequest
  ) {
    const isAdmin = hasStaffPermission(req, 'crm:edit');

    if (!isAdmin) {
      this.logger.warn(
        `Non-admin user ${privateLogId('actor', req.session.userId)} attempted to update CRM profile ${privateLogId('profile', profileId)}`
      );
      throw new HttpException(
        {
          statusCode: 403,
          error: ErrorCodes.AUTHZ_FORBIDDEN.code,
          message: 'Staff or admin role required',
        },
        403
      );
    }

    if (!z.string().uuid().safeParse(profileId).success) {
      throw new HttpException(
        { statusCode: 400, error: ErrorCodes.VALIDATION_INPUT_INVALID.code },
        400
      );
    }
    const parsed = z
      .object({
        address: crmAddressEditSchema.optional(),
        legal: crmLegalEditSchema.optional(),
        title: z.string().max(256).nullable().optional(),
        email: z.string().max(254).nullable().optional(),
        mobile: z.string().max(32).nullable().optional(),
      })
      .strict()
      .safeParse(dto);
    if (!parsed.success) {
      const fields = parsed.error.issues.flatMap(({ path }) => {
        if (path.length === 1 && ['title', 'email', 'mobile'].includes(String(path[0])))
          return [String(path[0])];
        if (
          path.length === 2 &&
          path[0] === 'address' &&
          ['provinceId', 'cityId', 'fullAddress', 'postalCode'].includes(String(path[1]))
        )
          return [String(path[1])];
        if (
          path.length === 3 &&
          path[0] === 'legal' &&
          path[1] === 'changes' &&
          Object.hasOwn(crmLegalChangesSchema.shape, String(path[2]))
        )
          return [String(path[2])];
        return [];
      });
      throw new InputFieldException(fields);
    }

    const result = await this.crmV2Service.updateProfile(
      profileId,
      {
        ...(parsed.data.address ? { address: parsed.data.address } : {}),
        ...(parsed.data.legal ? { legal: parsed.data.legal } : {}),
        ...(parsed.data.title !== undefined ? { title: parsed.data.title } : {}),
        ...(parsed.data.email !== undefined ? { email: parsed.data.email } : {}),
        ...(parsed.data.mobile !== undefined ? { mobile: parsed.data.mobile } : {}),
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
        {
          statusCode: 400,
          error: ErrorCodes.VALIDATION_INPUT_INVALID.code,
          message: result.error,
        },
        400
      );
    }

    return {
      ...result,
      viewerPermissions: {
        canReadDocuments: hasStaffPermission(req, 'verification:read'),
        canEdit: hasStaffPermission(req, 'crm:edit'),
        canEditIdentity: hasStaffPermission(req, 'crm:edit-identity'),
        canVerify: hasStaffPermission(req, 'crm:verify'),
        canOverrideVerification:
          hasStaffPermission(req, 'crm:verify') && hasStaffPermission(req, 'admin:config:write'),
        canManageUser: hasStaffPermission(req, 'admin:users:edit'),
      },
    };
  }

  /**
   * POST /api/crm/profiles/:profileId/verify
   *
   * Changes the verification state of a profile. Actions:
   * - `verify` — marks profile as VERIFIED (from DRAFT, ACTIVE or PENDING_VERIFICATION)
   * - `unverify` — reverts to ACTIVE (from VERIFIED)
   * - `reverify` — sets PENDING_VERIFICATION (from VERIFIED), flags for re-verification
   *
   * Reason is required for unverify/reverify.
   * Permission: admin or staff with crm:verify role required.
   * Audit: verification_change with before/after state, actor, reason.
   */
  @Post('profiles/:profileId/verify')
  @RequiresStepUp()
  @HttpCode(200)
  @ApiOperation({ summary: 'Change profile verification state (staff)' })
  @ApiParam({
    name: 'profileId',
    required: true,
    description: 'UUID of the profile to verify/unverify/reverify.',
    type: String,
  })
  @ApiBody({
    schema: {
      type: 'object',
      additionalProperties: false,
      required: ['action'],
      properties: {
        action: {
          type: 'string',
          enum: ['verify', 'unverify', 'reverify'],
          description: 'Verification action',
        },
        reason: {
          type: 'string',
          maxLength: 1000,
          description: 'Reason for the action (required for unverify/reverify)',
        },
        evidence: {
          type: 'array',
          maxItems: 5,
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['type', 'key'],
            properties: {
              type: { type: 'string', enum: [...VERIFICATION_DOCUMENT_TYPES] },
              key: { type: 'string', maxLength: 1024 },
            },
          },
        },
        overrideReason: {
          type: 'string',
          minLength: 1,
          maxLength: 1000,
          description:
            'Explicit document override, requiring active policy and elevated current permission.',
        },
      },
    },
  })
  @ApiResponse({ status: 200, description: 'Verification state changed successfully' })
  @ApiResponse({ status: 400, description: 'Validation error — invalid action or missing reason' })
  @ApiResponse({ status: 401, description: 'Not authenticated' })
  @ApiResponse({ status: 403, description: 'Staff or admin role required' })
  @ApiResponse({ status: 404, description: 'Profile not found' })
  async verifyProfile(
    @Param('profileId') profileId: string,
    @Body() dto: VerifyProfileDto,
    @Req() req: AuthenticatedRequest
  ) {
    const isAdmin = hasStaffPermission(req, 'crm:verify');

    if (!isAdmin) {
      this.logger.warn(
        `Non-admin user ${privateLogId('actor', req.session.userId)} attempted to verify profile ${privateLogId('profile', profileId)}`
      );
      throw new HttpException(
        {
          statusCode: 403,
          error: ErrorCodes.AUTHZ_FORBIDDEN.code,
          message: 'Staff or admin role required',
        },
        403
      );
    }

    const parsed = z
      .object({
        action: z.enum(['verify', 'unverify', 'reverify']),
        reason: z.string().trim().max(1000).optional(),
        evidence: z
          .array(
            z
              .object({
                type: z.enum(VERIFICATION_DOCUMENT_TYPES),
                key: z.string().min(1).max(1024),
              })
              .strict()
          )
          .max(5)
          .optional(),
        overrideReason: z.string().trim().min(1).max(1000).optional(),
      })
      .strict()
      .safeParse(dto);
    if (!parsed.success)
      throw new HttpException(
        {
          statusCode: 400,
          error: ErrorCodes.VALIDATION_INPUT_INVALID.code,
          message: 'Invalid verification action or reason',
        },
        400
      );

    const result = await this.crmV2Service.verifyProfile(
      profileId,
      {
        action: parsed.data.action,
        ...(parsed.data.reason !== undefined ? { reason: parsed.data.reason } : {}),
        ...(parsed.data.evidence !== undefined ? { evidence: parsed.data.evidence } : {}),
        ...(parsed.data.overrideReason !== undefined
          ? { overrideReason: parsed.data.overrideReason }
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
          message: 'Profile not found',
        },
        404
      );
    }

    if ('error' in result) {
      throw new HttpException(
        {
          statusCode: 400,
          error: ErrorCodes.VALIDATION_INPUT_INVALID.code,
          message: result.error,
        },
        400
      );
    }

    this.logger.debug(
      `Verification changed: profileId=${privateLogId('profile', profileId)}, ${result.previousStatus} → ${result.newStatus}, ` +
        `action=${dto.action}, actor=${privateLogId('actor', req.session.userId)}`
    );

    return result;
  }

  /**
   * POST /api/crm/users/:userId/force-password-change
   *
   * Forces a password change for the specified user on their next login.
   * Permission: admin required.
   * Audit: password_change_forced with actor, reason, ip.
   */
  @Post('users/:userId/force-password-change')
  @RequiresStepUp()
  @HttpCode(200)
  @ApiOperation({ summary: 'Force password change for a user (admin)' })
  @ApiParam({
    name: 'userId',
    required: true,
    description: 'UUID of the user to force password change for.',
    type: String,
  })
  @ApiBody({
    schema: {
      type: 'object',
      additionalProperties: false,
      required: ['reason'],
      properties: {
        reason: {
          type: 'string',
          minLength: 1,
          maxLength: 1000,
          description: 'Reason for forcing the password change',
        },
      },
    },
  })
  @ApiResponse({ status: 200, description: 'Password change forced successfully' })
  @ApiResponse({ status: 400, description: 'Validation error' })
  @ApiResponse({ status: 401, description: 'Not authenticated' })
  @ApiResponse({ status: 403, description: 'Admin role required' })
  @ApiResponse({ status: 404, description: 'User not found' })
  async forcePasswordChange(
    @Param('userId') userId: string,
    @Body() dto: ForcePasswordChangeDto,
    @Req() req: AuthenticatedRequest
  ) {
    const isAdmin = hasStaffPermission(req, 'admin:users:edit');

    if (!isAdmin) {
      this.logger.warn(
        `Non-admin user ${privateLogId('actor', req.session.userId)} attempted to force password change for user ${privateLogId('actor', userId)}`
      );
      throw new HttpException(
        {
          statusCode: 403,
          error: ErrorCodes.AUTHZ_FORBIDDEN.code,
          message: 'Admin role required',
        },
        403
      );
    }

    const parsed = z
      .object({ reason: z.string().trim().min(1).max(1000) })
      .strict()
      .safeParse(dto);
    if (!parsed.success)
      throw new HttpException(
        {
          statusCode: 400,
          error: ErrorCodes.VALIDATION_INPUT_INVALID.code,
          message: 'A valid reason is required',
        },
        400
      );

    const result = await this.crmV2Service.forcePasswordChange(
      userId,
      parsed.data.reason,
      req.session,
      req.ip ?? 'unknown'
    );

    if (!result) {
      throw new HttpException(
        {
          statusCode: 404,
          error: ErrorCodes.NOT_FOUND_RESOURCE.code,
          message: 'User not found',
        },
        404
      );
    }

    if ('error' in result) {
      throw new HttpException(
        {
          statusCode: 400,
          error: ErrorCodes.VALIDATION_INPUT_INVALID.code,
          message: result.error,
        },
        400
      );
    }

    this.logger.debug(
      `Password change forced: userId=${privateLogId('actor', userId)}, actor=${privateLogId('actor', req.session.userId)}`
    );

    return result;
  }

  /**
   * POST /api/crm/users/:userId/expire-sessions
   *
   * Expires all active sessions for the specified user.
   * Permission: admin required.
   * Audit: sessions_expired with actor, reason, ip.
   */
  @Post('users/:userId/expire-sessions')
  @RequiresStepUp()
  @HttpCode(200)
  @ApiOperation({ summary: 'Expire all sessions for a user (admin)' })
  @ApiParam({
    name: 'userId',
    required: true,
    description: 'UUID of the user whose sessions should be expired.',
    type: String,
  })
  @ApiBody({
    schema: {
      type: 'object',
      additionalProperties: false,
      required: ['reason'],
      properties: {
        reason: {
          type: 'string',
          minLength: 1,
          maxLength: 1000,
          description: 'Reason for expiring sessions',
        },
      },
    },
  })
  @ApiResponse({ status: 200, description: 'Sessions expired successfully' })
  @ApiResponse({ status: 400, description: 'Validation error' })
  @ApiResponse({ status: 401, description: 'Not authenticated' })
  @ApiResponse({ status: 403, description: 'Admin role required' })
  @ApiResponse({ status: 404, description: 'User not found' })
  async expireSessions(
    @Param('userId') userId: string,
    @Body() dto: ExpireSessionsDto,
    @Req() req: AuthenticatedRequest
  ) {
    const isAdmin = hasStaffPermission(req, 'admin:users:edit');

    if (!isAdmin) {
      this.logger.warn(
        `Non-admin user ${privateLogId('actor', req.session.userId)} attempted to expire sessions for user ${privateLogId('actor', userId)}`
      );
      throw new HttpException(
        {
          statusCode: 403,
          error: ErrorCodes.AUTHZ_FORBIDDEN.code,
          message: 'Admin role required',
        },
        403
      );
    }

    const parsed = z
      .object({ reason: z.string().trim().min(1).max(1000) })
      .strict()
      .safeParse(dto);
    if (!parsed.success)
      throw new HttpException(
        {
          statusCode: 400,
          error: ErrorCodes.VALIDATION_INPUT_INVALID.code,
          message: 'A valid reason is required',
        },
        400
      );

    const result = await this.crmV2Service.expireSessions(
      userId,
      parsed.data.reason,
      req.session,
      req.ip ?? 'unknown'
    );

    if (!result) {
      throw new HttpException(
        {
          statusCode: 404,
          error: ErrorCodes.NOT_FOUND_RESOURCE.code,
          message: 'User not found',
        },
        404
      );
    }

    if ('error' in result) {
      throw new HttpException(
        {
          statusCode: 400,
          error: ErrorCodes.VALIDATION_INPUT_INVALID.code,
          message: result.error,
        },
        400
      );
    }

    this.logger.debug(
      `Sessions expired: userId=${privateLogId('actor', userId)}, actor=${privateLogId('actor', req.session.userId)}`
    );

    return result;
  }

  /**
   * DELETE /api/crm/profiles/:profileId
   *
   * Soft-deletes (archives) a customer profile. Profiles with active
   * orders, contracts, unpaid invoices, or non-zero wallet balance
   * cannot be deleted. Legal profiles cannot be deleted if they would
   * leave the legal entity with no owner (last owner check).
   *
   * Reason is required. This is a soft delete — the row remains in
   * the database with the `archived` flag set to true.
   *
   * Permission: admin required.
   * Audit: profile_deleted with reason, actor, ip.
   */
  @Delete('profiles/:profileId')
  @RequiresStepUp()
  @HttpCode(200)
  @ApiOperation({ summary: 'Delete (archive) a customer profile (admin)' })
  @ApiParam({
    name: 'profileId',
    required: true,
    description: 'UUID of the profile to delete.',
    type: String,
  })
  @ApiBody({
    schema: {
      type: 'object',
      additionalProperties: false,
      required: ['reason'],
      properties: {
        reason: {
          type: 'string',
          minLength: 1,
          maxLength: 1000,
          description: 'Reason for the deletion',
        },
      },
    },
  })
  @ApiResponse({ status: 200, description: 'Profile archived successfully' })
  @ApiResponse({ status: 400, description: 'Validation error — reason required' })
  @ApiResponse({ status: 401, description: 'Not authenticated' })
  @ApiResponse({ status: 403, description: 'Admin role required' })
  @ApiResponse({ status: 404, description: 'Profile not found' })
  @ApiResponse({ status: 409, description: 'Business constraint blocks deletion' })
  async deleteProfile(
    @Param('profileId') profileId: string,
    @Body() dto: DeleteProfileDto,
    @Req() req: AuthenticatedRequest
  ) {
    const isAdmin = hasStaffPermission(req, 'admin:users:edit');

    if (!isAdmin) {
      this.logger.warn(
        `Non-admin user ${privateLogId('actor', req.session.userId)} attempted to delete profile ${privateLogId('profile', profileId)}`
      );
      throw new HttpException(
        {
          statusCode: 403,
          error: ErrorCodes.AUTHZ_FORBIDDEN.code,
          message: 'Admin role required',
        },
        403
      );
    }

    const parsed = z
      .object({ reason: z.string().trim().min(1).max(1000) })
      .strict()
      .safeParse(dto);
    if (!parsed.success)
      throw new HttpException(
        {
          statusCode: 400,
          error: ErrorCodes.VALIDATION_INPUT_INVALID.code,
          message: 'A valid reason is required',
        },
        400
      );

    const result = await this.crmV2Service.deleteProfile(
      profileId,
      parsed.data.reason,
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

    if ('errorCode' in result) {
      // Map business-constraint error codes to appropriate HTTP statuses
      const httpStatus =
        result.errorCode === 'CRM:PROFILE:DELETION_BLOCKED' ||
        result.errorCode === 'CRM:PROFILE:ALREADY_ARCHIVED' ||
        result.errorCode === 'CRM:PROFILE:LAST_OWNER'
          ? 409
          : 400;

      throw new HttpException(
        {
          statusCode: httpStatus,
          error: result.errorCode,
          blocker: result.blocker,
          count: result.count,
        },
        httpStatus
      );
    }

    this.logger.debug(
      `Profile ${privateLogId('profile', profileId)} archived by ${privateLogId('actor', req.session.userId)}`
    );

    return { success: true, profileId, archivedAt: result.archivedAt };
  }

  /**
   * GET /api/crm/dashboard/pending-verification
   *
   * Returns the count and last 5 profiles pending verification for the
   * staff dashboard widget. Applies the same permission check as other
   * CRM endpoints.
   *
   * Permission: admin or staff with crm:verify role required.
   */
  @Get('dashboard/pending-verification')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Get pending verification profile count and last 5 entries for dashboard widget',
  })
  @ApiResponse({
    status: 200,
    description:
      'Pending verification widget data. Disabled verification returns enabled=false and no profile data.',
    schema: {
      type: 'object',
      properties: {
        enabled: { type: 'boolean' },
        count: { type: 'integer' },
        profiles: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              profileType: { type: 'string' },
              firstName: { type: 'string', nullable: true },
              lastName: { type: 'string', nullable: true },
              legalName: { type: 'string', nullable: true },
              createdAt: { type: 'string' },
            },
          },
        },
      },
    },
  })
  @ApiResponse({ status: 401, description: 'Not authenticated' })
  @ApiResponse({ status: 403, description: 'Staff or admin role required' })
  async getPendingVerification(@Req() req: AuthenticatedRequest) {
    const isAdmin = hasStaffPermission(req, 'crm:verify');

    if (!isAdmin) {
      this.logger.warn(
        `Non-admin user ${privateLogId('actor', req.session.userId)} attempted to access pending verification dashboard widget`
      );
      throw new HttpException(
        {
          statusCode: 403,
          error: ErrorCodes.AUTHZ_FORBIDDEN.code,
          message: 'Staff or admin role required',
        },
        403
      );
    }

    return recheckStaffAuthorityAfter(req.session, 'crm:verify', () =>
      this.crmV2Service.getPendingVerification()
    );
  }
}
