import { privateLogId } from '@barghsa/shared/log-privacy';
import {
  NOTIFICATION_TEMPLATE_BODY_LIMIT,
  parseTemplateEventKey,
} from '@barghsa/shared/notifications';
import { rejectContentFields } from './content-input-fields.js';
import { assertStaffTeamFields, assertStaffRoutingFields } from './staff-team-fields.js';
import { assertServiceSettingsFields } from './service-settings-fields.js';
import { hasStaffPermission } from '../session/staff-permissions.js';
import { recheckStaffAuthorityAfter, withStaffReadAuthority } from './staff-read-authority.js';
import {
  readVerificationModeHistory,
  type VerificationModeConfig,
} from './verification-mode-config.js';
import {
  activateRecoveryDraft,
  activationHistoryQuery,
  activationPageSize,
  stageRecoveryDraft,
} from './config-activation-history.js';
import type { ServiceSetting } from './service-settings-recovery.js';
import { searchStaffAccounts } from './staff-account-search.js';
import {
  Body,
  BadRequestException,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  HttpException,
  Logger,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBody, ApiOperation, ApiParam, ApiQuery, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ApiZodBody } from '../openapi/zod-body.decorator.js';
import { z } from 'zod';
import {
  AdminService,
  type UpdateStaffRolesResult,
  type StaffRoleDto,
  type EffectivePermissionsResult,
  type StaffListResult,
  type StaffUserSummary,
  type DisableStaffResult,
  type StaffListQuery,
  type StaffAuditResult,
  type StaffAuditQuery,
} from './admin.service.js';
import { BrandConfigService } from './brand-config.service.js';
import { TosService } from '../tos/tos.service.js';
import {
  NotificationTemplateService,
  type NotificationTemplateResult,
  type CreateNotificationTemplateInput,
  type PageTemplatesOptions,
  type RenderedTemplate,
} from '../notifications/notification-template.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import type { TosVersionDetail, UpdateTosVersionFields } from '../tos/tos.service.js';
import { StepUpGuard, RequiresStepUp } from '../session/step-up.guard.js';
import { SessionAuthGuard } from '../session/session.guard.js';
import type { AuthenticatedRequest } from '../session/session.guard.js';
import { ErrorCodes } from '@barghsa/shared/errors';
import { assertEmptyCommandBody } from '../common/empty-command-body.js';
import { InputFieldException } from '../common/input-field.exception.js';
import { assertGreenSettingsFields } from './electricity-settings-fields.js';
import {
  greenRecoveryActivateBody,
  greenRecoveryHistoryQuery,
  greenRecoveryStageBody,
} from './green-electricity-recovery.js';
import { assertWalletLimitFields } from './limit-settings-fields.js';
import {
  activateElectricitySetting,
  stageElectricitySetting,
  type ElectricitySettingRoute,
} from './electricity-setting-recovery.js';

import {
  STAFF_TEAM_SKILL_TAGS_MAX,
  STAFF_TEAM_SKILL_TAG_MAX,
  STAFF_TEAM_MEMBERS_MAX,
  STAFF_TEAM_DESCRIPTION_MAX,
  STAFF_TEAM_USER_ID_MAX,
  STAFF_ASSIGNMENT_WORK_TYPES,
  STAFF_ASSIGNMENT_STRATEGIES,
  STAFF_ASSIGNMENT_MAX_FALLBACKS,
  MAX_ESCALATION_DELAY_HOURS,
  MAX_SERVICE_RESPONSE_TARGET_HOURS,
  ESCALATION_CHANNELS,
  defaultBrandPalette,
  TERMS_CONTENT_MAX_LENGTH,
} from '@barghsa/shared/admin';

const TEMPLATE_MAX_VARIABLES = 100;
const TEMPLATE_VARIABLE_MAX_LENGTH = 100;
const TEMPLATE_SAMPLE_MAX_LENGTH = 4_096;
const termsContent = z
  .string()
  .min(1)
  .max(TERMS_CONTENT_MAX_LENGTH)
  .refine((value) => !!value.trim());
const templateBody = z.string().min(1).max(NOTIFICATION_TEMPLATE_BODY_LIMIT);
const templateVariableName = z.string().min(1).max(TEMPLATE_VARIABLE_MAX_LENGTH);
const templateVariables = z
  .array(
    z.union([
      templateVariableName,
      z.strictObject({
        name: templateVariableName,
        description: z.string().max(500).nullable().optional(),
      }),
    ])
  )
  .max(TEMPLATE_MAX_VARIABLES);
const templateVariablesOpenApi = {
  type: 'array' as const,
  maxItems: TEMPLATE_MAX_VARIABLES,
  items: {
    oneOf: [
      {
        type: 'string' as const,
        maxLength: TEMPLATE_VARIABLE_MAX_LENGTH,
        description: 'Variable name (legacy string form)',
      },
      {
        type: 'object' as const,
        additionalProperties: false,
        properties: {
          name: {
            type: 'string' as const,
            maxLength: TEMPLATE_VARIABLE_MAX_LENGTH,
            description: 'Placeholder name',
          },
          description: {
            type: 'string' as const,
            maxLength: 500,
            nullable: true,
            description: 'Human-readable description',
          },
        },
        required: ['name'],
      },
    ],
  },
  description: 'Allow-listed variable names (+ optional descriptions)',
};

const teamLists = {
  skillTags: {
    type: 'array' as const,
    maxItems: STAFF_TEAM_SKILL_TAGS_MAX,
    items: { type: 'string' as const, minLength: 1, maxLength: STAFF_TEAM_SKILL_TAG_MAX },
    uniqueItems: true,
    example: ['billing'],
  },
  memberUserIds: {
    type: 'array' as const,
    maxItems: STAFF_TEAM_MEMBERS_MAX,
    items: { type: 'string' as const, minLength: 1, maxLength: STAFF_TEAM_USER_ID_MAX },
    uniqueItems: true,
  },
};
const assignmentChoiceProperties = {
  teamId: { type: 'string' as const, format: 'uuid' },
  strategy: { type: 'string' as const, enum: [...STAFF_ASSIGNMENT_STRATEGIES] },
};
const escalationLevelRequest = {
  type: 'object' as const,
  additionalProperties: false,
  properties: {
    delayHours: {
      type: 'integer' as const,
      nullable: true,
      minimum: 1,
      maximum: MAX_ESCALATION_DELAY_HOURS,
    },
    channels: {
      type: 'array' as const,
      minItems: 1,
      maxItems: ESCALATION_CHANNELS.length,
      uniqueItems: true,
      description: 'When supplied, must include in_app',
      items: { type: 'string' as const, enum: [...ESCALATION_CHANNELS] },
    },
  },
};
const escalationPolicyRequest = {
  type: 'object' as const,
  nullable: true,
  additionalProperties: false,
  required: ['level2', 'level3'],
  properties: { level2: escalationLevelRequest, level3: escalationLevelRequest },
};
const assignmentRulesSchema = {
  type: 'object' as const,
  additionalProperties: false,
  properties: Object.fromEntries(
    STAFF_ASSIGNMENT_WORK_TYPES.map((type) => [
      type,
      {
        type: 'object' as const,
        additionalProperties: false,
        properties: {
          ...assignmentChoiceProperties,
          teamId: { ...assignmentChoiceProperties.teamId, nullable: true },
          fallbacks: {
            type: 'array' as const,
            maxItems: STAFF_ASSIGNMENT_MAX_FALLBACKS,
            items: {
              type: 'object' as const,
              additionalProperties: false,
              properties: assignmentChoiceProperties,
              required: ['teamId', 'strategy'],
            },
          },
        },
      },
    ])
  ),
};

const staffRoleIds = z
  .array(z.string().min(1, { message: 'VALIDATION:INPUT:MISSING' }).max(100))
  .max(50);
export const CreateStaffUserSchema = z.strictObject({
  username: z
    .string()
    .trim()
    .toLowerCase()
    .min(1, { message: 'VALIDATION:INPUT:MISSING' })
    .max(255)
    .refine(
      (val) => {
        // Must be a valid email or E.164 phone number
        const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        const e164Re = /^\+[1-9]\d{6,14}$/;
        return emailRe.test(val) || e164Re.test(val);
      },
      { message: 'AUTH:REGISTER:INVALID_USERNAME' }
    )
    .describe('Email or E.164 phone number'),
  firstName: z
    .string()
    .min(1, { message: 'VALIDATION:INPUT:MISSING' })
    .max(100)
    .describe('Staff first name'),
  lastName: z
    .string()
    .min(1, { message: 'VALIDATION:INPUT:MISSING' })
    .max(100)
    .describe('Staff last name'),
  roleIds: staffRoleIds.optional().default([]).describe('Initial named role IDs (optional)'),
  activationMethod: z
    .enum(['tempPassword', 'link'])
    .describe('How the staff user activates their account'),
});

export type CreateStaffUserDto = z.infer<typeof CreateStaffUserSchema>;

/**
 * Zod schema for brand config body (T-09.01.01).
 *
 * Validates the config JSON for the PUT /api/admin/branding/config endpoint.
 */
const assetUrl = z
  .string()
  .max(2048)
  .refine((value) => {
    if (/^\/api\/public\/branding\/assets\/[a-f0-9-]{36}\/[a-f0-9]{64}$/.test(value)) return true;
    try {
      const url = new URL(value);
      return url.protocol === 'https:' && !url.username && !url.password;
    } catch {
      return false;
    }
  }, 'Use a persistent HTTPS asset URL');
const hexColorRe = /^#[0-9a-fA-F]{6}$/;
const colorLuminance = (hex: string) => {
  const channels = [1, 3, 5].map((start) => {
    const value = Number.parseInt(hex.slice(start, start + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return channels[0]! * 0.2126 + channels[1]! * 0.7152 + channels[2]! * 0.0722;
};
const readableBackground = (text: string) => (background: string) => {
  const light = Math.max(colorLuminance(background), colorLuminance(text));
  const dark = Math.min(colorLuminance(background), colorLuminance(text));
  return (light + 0.05) / (dark + 0.05) >= 4.5;
};

export const UpsertBrandConfigSchema = z.strictObject({
  expectedVersion: z.number().int().min(0).max(2147483647).describe('Last observed saved version'),
  logoUploadKey: z
    .string()
    .max(255)
    .optional()
    .describe('Verified branding logo upload owned by the editor'),
  faviconUploadKey: z
    .string()
    .max(255)
    .optional()
    .describe('Verified favicon upload owned by the editor'),
  logoDarkUploadKey: z
    .string()
    .max(255)
    .optional()
    .describe('Verified dark-mode logo upload owned by the editor'),
  config: z
    .strictObject({
      appTitle: z.string().min(1).max(100).optional().default('Barghsa'),
      appTitleFa: z.string().trim().min(1).max(100).optional().default('برقسا'),
      supportEmail: z.email().max(254).optional().default('info@barghsa.com'),
      supportPhone: z
        .string()
        .regex(/^\+?[0-9 ()-]{7,25}$/)
        .optional()
        .default('021-26658042'),
      supportMobile: z
        .string()
        .regex(/^\+?[0-9 ()-]{7,25}$/)
        .optional()
        .default('09002550292'),
      slogan: z.string().max(200).optional().default(''),
      primaryColor: z
        .string()
        .regex(hexColorRe, 'Must be a valid 6-char hex color')
        .optional()
        .default(defaultBrandPalette.primaryColor),
      secondaryColor: z
        .string()
        .regex(hexColorRe, 'Must be a valid 6-char hex color')
        .optional()
        .default(defaultBrandPalette.secondaryColor),
      accentColor: z
        .string()
        .regex(hexColorRe, 'Must be a valid 6-char hex color')
        .optional()
        .default(defaultBrandPalette.accentColor),
      darkPrimaryColor: z.string().regex(hexColorRe).optional(),
      darkSecondaryColor: z.string().regex(hexColorRe).optional(),
      darkAccentColor: z.string().regex(hexColorRe).optional(),
      backgroundColor: z
        .string()
        .regex(hexColorRe)
        .refine(readableBackground('#203631'), 'Background must contrast with light-mode text')
        .optional()
        .default(defaultBrandPalette.backgroundColor),
      darkBackgroundColor: z
        .string()
        .regex(hexColorRe)
        .refine(readableBackground('#e7eee6'), 'Background must contrast with dark-mode text')
        .optional()
        .default(defaultBrandPalette.darkBackgroundColor),
      fontFamily: z.enum(['vazirmatn', 'tahoma']).optional().default('vazirmatn'),
      borderRadiusRem: z.number().min(0).max(1.5).optional().default(0.75),
      spacingScale: z.number().min(0.875).max(1.25).optional().default(1),
      logoUrl: assetUrl.nullable().optional().default(null),
      logoDarkUrl: assetUrl
        .nullable()
        .optional()
        .default(null)
        .describe('Persistent HTTPS or owned sealed branding image; absent uses the light logo'),
      faviconUrl: assetUrl.nullable().optional().default(null),
      darkMode: z.boolean().optional().default(false),
      themeMode: z.enum(['light', 'dark', 'system']).optional(),
      themeDefault: z
        .enum(['light', 'dark', 'system'])
        .optional()
        .describe('Fallback when the theme policy permits user choice and no preference is set'),
      numberStyle: z.enum(['locale', 'persian', 'western']).optional().default('locale'),
    })
    .transform((config) => ({
      ...config,
      ...(config.themeMode ? { darkMode: config.themeMode === 'dark' } : {}),
    }))
    .describe('Brand configuration'),
});
export interface BrandConfigDto {
  id: string;
  config: Record<string, unknown>;
  version: number;
  status: 'draft' | 'active' | 'superseded';
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

/**
 * Zod schema for the profile-verification-mode request body.
 */
export const SetProfileVerificationModeSchema = z.strictObject({
  mode: z.enum(['DISABLED', 'MANUAL', 'API']),
  expectedVersion: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  action: z.enum(['draft', 'activate']),
});
const restoreVerificationModeSchema = z.strictObject({
  action: z.literal('restore'),
  sourceId: z.uuid(),
  expectedVersion: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
});

export type SetProfileVerificationModeDto = z.infer<typeof SetProfileVerificationModeSchema>;

/**
 * Zod schema for the update-staff-roles request body.
 */
export const UpdateStaffRolesSchema = z.strictObject({
  roleIds: staffRoleIds.describe('Role IDs to assign'),
  reason: z.string().max(500).optional().describe('Optional reason for the role change'),
});

/**
 * API response for the create-staff-user endpoint.
 */
export interface CreateStaffUserApiResponse {
  userId: string;
  username: string;
  activationMethod: 'tempPassword' | 'link';
  temporaryPassword?: string;
  deliveryStatus?: 'queued';
  message: string;
}

/**
 * Admin controller for staff management endpoints.
 *
 * Routes require authentication and the capability checked by each handler.
 * Routes are prefixed with /api/admin.
 *
 * @UseGuards(SessionAuthGuard) — requires valid authenticated session.
 */
@ApiTags('Admin')
@Controller('api/admin')
@UseGuards(SessionAuthGuard)
export class AdminController {
  private readonly logger = new Logger(AdminController.name);

  /**
   * Permission gate for notification-template admin operations.
   *
   * The acceptance criteria for T-09.04.01 require the `admin:notifications:edit`
   * capability. Capabilities are read from current database roles.
   *
   * Centralized here so the capability check is a single enforcement point.
   */
  private assertNotificationPermission(req: AuthenticatedRequest): void {
    if (!hasStaffPermission(req, 'admin:notifications:edit')) {
      throw new HttpException(
        { statusCode: 403, error: ErrorCodes.AUTHZ_FORBIDDEN.code, message: 'Admin role required' },
        403
      );
    }
  }

  constructor(
    private readonly adminService: AdminService,
    private readonly brandConfigService: BrandConfigService,
    private readonly tosService: TosService,
    private readonly notificationTemplateService: NotificationTemplateService,
    private readonly notificationsService: NotificationsService
  ) {}

  /**
   * Permission gate for notification delivery configuration (S-09.06).
   *
   * The S-09.06 notification-delivery surface (email providers, SMS.ir
   * providers, and the daytime delivery window) is protected by the
   * `admin:notification-providers:edit` capability. Capabilities are read from current database roles.  Centralized here as a single enforcement point so the
   * whole S-09.06 surface uses one check.
   */
  private assertNotificationDeliveryEditPermission(req: AuthenticatedRequest): void {
    if (!hasStaffPermission(req, 'admin:notification-providers:edit')) {
      throw new HttpException(
        {
          statusCode: 403,
          error: ErrorCodes.AUTHZ_FORBIDDEN.code,
          message: 'Admin role required to manage notification delivery configuration',
        },
        403
      );
    }
  }

  @Get('staff-access')
  @ApiOperation({ summary: 'Read current staff-management capabilities' })
  staffAccess(@Req() req: AuthenticatedRequest) {
    return {
      userId: req.session.userId,
      canView: hasStaffPermission(req, 'admin:staff:view'),
      canCreate: hasStaffPermission(req, 'admin:users:create'),
      canEditRoles: hasStaffPermission(req, 'admin:roles:edit'),
      canDisable: hasStaffPermission(req, 'admin:staff:edit'),
    };
  }

  @Get('staff-role-options')
  @ApiOperation({ summary: 'Read assignable staff role names and descriptions' })
  @ApiResponse({
    status: 200,
    schema: {
      type: 'array',
      items: {
        type: 'object',
        required: ['roleId', 'name', 'description'],
        properties: {
          roleId: { type: 'string' },
          name: { type: 'string' },
          description: { type: 'string' },
        },
      },
    },
  })
  async staffRoleOptions(
    @Req() req: AuthenticatedRequest
  ): Promise<Pick<StaffRoleDto, 'roleId' | 'name' | 'description'>[]> {
    if (
      !hasStaffPermission(req, 'admin:users:create') &&
      !hasStaffPermission(req, 'admin:roles:edit')
    )
      throw new HttpException({ error: ErrorCodes.AUTHZ_FORBIDDEN.code }, 403);
    return (await this.adminService.listStaffRoles())
      .filter((role) => role.predefined)
      .map(({ roleId, name, description }) => ({ roleId, name, description }));
  }

  @Post('users/:userId/resend-activation')
  @HttpCode(200)
  @UseGuards(StepUpGuard)
  @RequiresStepUp()
  @ApiOperation({ summary: 'Replace a pending staff activation link' })
  @ApiBody({ required: false, schema: { type: 'object', additionalProperties: false } })
  @ApiResponse({ status: 200, description: 'Replacement activation queued.' })
  @ApiResponse({ status: 400, description: 'Invalid staff user ID or unexpected body' })
  async resendStaffActivation(
    @Param('userId') userId: string,
    @Req() req: AuthenticatedRequest,
    @Body() body?: unknown
  ): Promise<{ deliveryStatus: 'queued' }> {
    if (!hasStaffPermission(req, 'admin:users:create'))
      throw new HttpException({ error: ErrorCodes.AUTHZ_FORBIDDEN.code }, 403);
    if (!z.string().uuid().safeParse(userId).success)
      throw new HttpException({ error: ErrorCodes.VALIDATION_INPUT_INVALID.code }, 400);
    assertEmptyCommandBody(body);
    return this.adminService.resendStaffActivation(userId, req.session, req.ip ?? 'unknown');
  }

  /**
   * POST /api/admin/users/create-staff
   *
   * Creates a new staff user. Permission: admin or staff with admin:users:create role.
   *
   * The user is created with:
   * - A unique username (email or E.164 phone)
   * - First and last name
   * - An auto-created, verified individual profile
   * - Activation via temporary password (shown once) or activation link (24h)
   *
   * Rate limits:
   * - 10 creations per IP per hour
   */
  @Post('users/create-staff')
  @UseGuards(StepUpGuard)
  @RequiresStepUp()
  @HttpCode(201)
  @ApiOperation({ summary: 'Create a new staff user (admin)' })
  @ApiZodBody(CreateStaffUserSchema)
  @ApiResponse({
    status: 201,
    description: 'Staff user created successfully.',
    schema: {
      type: 'object',
      properties: {
        userId: { type: 'string', description: 'New staff user UUID' },
        username: { type: 'string', description: 'Normalized username' },
        activationMethod: { type: 'string', enum: ['tempPassword', 'link'] },
        temporaryPassword: {
          type: 'string',
          description: 'Temporary password (shown once, only for tempPassword method)',
        },
        deliveryStatus: {
          type: 'string',
          enum: ['queued'],
          description: 'Activation email queued for delivery',
        },
        message: { type: 'string', description: 'Human-readable success message' },
      },
    },
  })
  @ApiResponse({ status: 400, description: 'Validation error' })
  @ApiResponse({ status: 401, description: 'Not authenticated' })
  @ApiResponse({ status: 403, description: 'Admin role required' })
  @ApiResponse({ status: 409, description: 'Username already taken' })
  async createStaffUser(
    @Body() rawBody: unknown,
    @Req() req: AuthenticatedRequest
  ): Promise<CreateStaffUserApiResponse> {
    // ── Permission check: admin only ─────────────────────────────
    const isAdmin = hasStaffPermission(req, 'admin:users:create');

    if (!isAdmin) {
      this.logger.warn(
        `Non-admin user ${privateLogId('actor', req.session.userId)} attempted to create a staff user`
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

    // ── Validate with Zod ────────────────────────────────────────
    const parsed = CreateStaffUserSchema.safeParse(rawBody);

    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0];
      const message = firstIssue?.message ?? ErrorCodes.VALIDATION_INPUT_INVALID.code;

      if (message === 'AUTH:REGISTER:INVALID_USERNAME') {
        throw new HttpException({ statusCode: 400, error: message }, 400);
      }

      const names = ['username', 'firstName', 'lastName', 'roleIds', 'activationMethod'];
      const fields = [
        ...new Set(
          parsed.error.issues
            .map((issue) => issue.path[0])
            .filter((name): name is string => typeof name === 'string' && names.includes(name))
        ),
      ];
      if (fields.length) throw new InputFieldException(fields);

      throw new HttpException(
        { statusCode: 400, error: ErrorCodes.VALIDATION_INPUT_INVALID.code },
        400
      );
    }

    // ── Delegate to service ──────────────────────────────────────
    const ip = req.ip ?? req.socket?.remoteAddress ?? 'unknown';
    const result = await this.adminService.createStaffUser(parsed.data, req.session, ip);

    this.logger.log(
      `Staff user created: userId=${privateLogId('actor', result.userId)}, ` +
        `method=${result.activationMethod}, actor=${privateLogId('actor', req.session.userId)}`
    );

    // Build response — include activation-specific fields
    const response: CreateStaffUserApiResponse = {
      userId: result.userId,
      username: result.username,
      activationMethod: result.activationMethod,
      message: result.message,
    };

    if (result.activationMethod === 'tempPassword' && 'temporaryPassword' in result) {
      response.temporaryPassword = result.temporaryPassword;
    }

    if (result.activationMethod === 'link' && 'deliveryStatus' in result) {
      response.deliveryStatus = result.deliveryStatus;
    }

    return response;
  }

  /**
   * PUT /api/admin/users/:userId/roles
   *
   * Replaces the role set for a staff user (idempotent).
   * Requires step-up authentication.
   *
   * Permission: admin only (isAdmin session flag).
   *
   * @param userId - UUID of the target staff user
   * @param rawBody - { roleIds: string[], reason?: string }
   * @param req - Authenticated request with session
   */
  @Put('users/:userId/roles')
  @UseGuards(StepUpGuard)
  @RequiresStepUp()
  @ApiOperation({ summary: 'Update staff user roles (requires step-up)' })
  @ApiParam({ name: 'userId', description: 'Staff user UUID' })
  @ApiZodBody(UpdateStaffRolesSchema)
  @ApiResponse({
    status: 200,
    description: 'Roles updated successfully.',
    schema: {
      type: 'object',
      properties: {
        userId: { type: 'string' },
        roleIds: { type: 'array', items: { type: 'string' } },
        previousRoleIds: { type: 'array', items: { type: 'string' } },
      },
    },
  })
  @ApiResponse({ status: 400, description: 'Invalid role IDs' })
  @ApiResponse({ status: 401, description: 'Not authenticated' })
  @ApiResponse({ status: 403, description: 'Admin role required or step-up needed' })
  @ApiResponse({ status: 404, description: 'User not found' })
  async updateStaffRoles(
    @Param('userId') userId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthenticatedRequest
  ): Promise<UpdateStaffRolesResult> {
    // ── Permission check: admin only ─────────────────────────────
    const isAdmin = hasStaffPermission(req, 'admin:roles:edit');

    if (!isAdmin) {
      this.logger.warn(
        `Non-admin user ${privateLogId('actor', req.session.userId)} attempted to update roles for user ${privateLogId('actor', userId)}`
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

    // ── Validate with Zod ────────────────────────────────────────
    const parsed = UpdateStaffRolesSchema.safeParse(rawBody);

    if (!parsed.success) {
      const fields = [
        ...new Set(
          parsed.error.issues
            .map((issue) => issue.path[0])
            .filter((name): name is string => name === 'roleIds' || name === 'reason')
        ),
      ];
      if (fields.length) throw new InputFieldException(fields);
      throw new HttpException(
        { statusCode: 400, error: ErrorCodes.VALIDATION_INPUT_INVALID.code },
        400
      );
    }

    // ── Delegate to service ──────────────────────────────────────
    const ip = req.ip ?? req.socket?.remoteAddress ?? 'unknown';
    const result = await this.adminService.updateStaffRoles(
      userId,
      parsed.data.roleIds,
      req.session,
      ip,
      parsed.data.reason
    );

    this.logger.log(
      `Roles updated for user ${privateLogId('actor', userId)}: [${result.previousRoleIds.join(',')}] → ` +
        `[${result.roleIds.join(',')}], actor=${privateLogId('actor', req.session.userId)}`
    );

    return result;
  }

  /**
   * GET /api/admin/staff
   *
   * Lists staff accounts (T-10.01.01): platform admins plus any user holding
   * at least one staff role — separate from the CRM customer list. Each row
   * includes the default-profile name, aggregated role names, last login,
   * and status (active/disabled).
   *
   * Permission: `admin:staff:view`.
   */
  @Get('staff')
  @ApiOperation({ summary: 'List staff accounts' })
  @ApiQuery({ name: 'limit', required: false, description: 'Page size (1..200, default 50)' })
  @ApiQuery({ name: 'offset', required: false, description: 'Pagination offset (default 0)' })
  @ApiResponse({
    status: 200,
    description: 'Paginated staff list.',
    schema: {
      type: 'object',
      properties: {
        items: { type: 'array', items: { type: 'object' } },
        total: { type: 'number' },
        limit: { type: 'number' },
        offset: { type: 'number' },
      },
    },
  })
  @ApiResponse({ status: 403, description: 'Admin role required' })
  async listStaff(
    @Query('limit') limit: string | undefined,
    @Query('offset') offset: string | undefined,
    @Req() req: AuthenticatedRequest
  ): Promise<StaffListResult> {
    if (!hasStaffPermission(req, 'admin:staff:view')) {
      this.logger.warn(
        `Non-admin user ${privateLogId('actor', req.session.userId)} attempted to list staff accounts`
      );
      throw new HttpException(
        { statusCode: 403, error: ErrorCodes.AUTHZ_FORBIDDEN.code, message: 'Admin role required' },
        403
      );
    }
    const parsedLimit = limit !== undefined ? Number.parseInt(limit, 10) : Number.NaN;
    const parsedOffset = offset !== undefined ? Number.parseInt(offset, 10) : Number.NaN;
    const listQuery: StaffListQuery = {};
    if (Number.isFinite(parsedLimit)) listQuery.limit = parsedLimit;
    if (Number.isFinite(parsedOffset)) listQuery.offset = parsedOffset;
    return recheckStaffAuthorityAfter(req.session, 'admin:staff:view', () =>
      this.adminService.listStaff(listQuery)
    );
  }

  @Get('staff/search')
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({ summary: 'Find staff accounts by name or username' })
  @ApiQuery({
    name: 'q',
    type: String,
    required: true,
    description: 'Staff name or username, 2–100 characters',
  })
  searchStaffAccounts(@Req() req: AuthenticatedRequest, @Query('q') q: unknown) {
    if (!hasStaffPermission(req, 'admin:staff:view')) {
      throw new HttpException(
        { statusCode: 403, error: ErrorCodes.AUTHZ_FORBIDDEN.code, message: 'Admin role required' },
        403
      );
    }
    const search = typeof q === 'string' ? q.trim() : '';
    if (search.length < 2 || search.length > 100) {
      throw new BadRequestException('Invalid staff search');
    }
    return searchStaffAccounts(search, req.session);
  }

  @Get('staff/accounts/:userId')
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({ summary: 'Get one staff account' })
  @ApiParam({ name: 'userId', description: 'Staff account ID' })
  @ApiResponse({ status: 200, description: 'Staff account summary', schema: { type: 'object' } })
  @ApiResponse({ status: 403, description: 'Staff directory access is required' })
  @ApiResponse({ status: 404, description: 'Staff account not found' })
  getStaffAccount(
    @Param('userId') userId: string,
    @Req() req: AuthenticatedRequest
  ): Promise<StaffUserSummary> {
    if (!hasStaffPermission(req, 'admin:staff:view')) {
      throw new HttpException(
        { statusCode: 403, error: ErrorCodes.AUTHZ_FORBIDDEN.code, message: 'Admin role required' },
        403
      );
    }
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(userId))
      throw new NotFoundException('Staff account not found');
    return this.adminService.getStaffAccount(userId, req.session);
  }

  /**
   * POST /api/admin/staff/:userId/disable
   *
   * Disables a staff account (T-10.01.01): revokes every active session,
   * consumes every refresh token, and prevents future login/password-reset
   * until the account is re-enabled (re-enable is a later slice). Requires
   * step-up authentication.
   *
   * Permission: `admin:staff:edit`.
   */
  @Post('staff/:userId/disable')
  @HttpCode(200)
  @UseGuards(StepUpGuard)
  @RequiresStepUp()
  @ApiOperation({ summary: 'Disable a staff account (requires step-up)' })
  @ApiBody({ required: false, schema: { type: 'object', additionalProperties: false } })
  @ApiParam({ name: 'userId', description: 'Staff user UUID' })
  @ApiResponse({
    status: 200,
    description: 'Staff account disabled.',
    schema: {
      type: 'object',
      properties: {
        userId: { type: 'string' },
        username: { type: 'string' },
        status: { type: 'string', enum: ['disabled'] },
        disabledAt: { type: 'string' },
        alreadyDisabled: { type: 'boolean' },
      },
    },
  })
  @ApiResponse({ status: 400, description: 'Self-disablement or unexpected request body' })
  @ApiResponse({ status: 401, description: 'Not authenticated or step-up needed' })
  @ApiResponse({ status: 403, description: 'Admin role required' })
  @ApiResponse({ status: 404, description: 'Staff user not found' })
  async disableStaff(
    @Param('userId') userId: string,
    @Req() req: AuthenticatedRequest,
    @Body() body?: unknown
  ): Promise<DisableStaffResult> {
    // ── Permission check: admin only ─────────────────────────────
    const isAdmin = hasStaffPermission(req, 'admin:staff:edit');

    if (!isAdmin) {
      this.logger.warn(
        `Non-admin user ${privateLogId('actor', req.session.userId)} attempted to disable staff user ${privateLogId('actor', userId)}`
      );
      throw new HttpException(
        { statusCode: 403, error: ErrorCodes.AUTHZ_FORBIDDEN.code, message: 'Admin role required' },
        403
      );
    }

    assertEmptyCommandBody(body);
    const ip = req.ip ?? req.socket?.remoteAddress ?? 'unknown';
    return this.adminService.disableStaff({
      userId,
      actor: req.session,
      ip,
    });
  }

  /**
   * GET /api/admin/staff/audit
   *
   * Staff permission audit timeline (T-10.01.02): `role_change` audit
   * events — who granted or removed which role, for whom, when, and with
   * what reason. Filterable by target staff user and by date range, and
   * paginated like the staff list.
   *
   * Permission: `admin:staff:view`.
   */
  @Get('staff/audit')
  @ApiOperation({ summary: 'Staff permission audit timeline (role changes)' })
  @ApiQuery({
    name: 'userId',
    required: false,
    description: 'Filter to role changes of one staff user (UUID)',
  })
  @ApiQuery({
    name: 'from',
    required: false,
    description: 'Inclusive lower bound (ISO timestamp) on event time',
  })
  @ApiQuery({
    name: 'to',
    required: false,
    description: 'Inclusive upper bound (ISO timestamp) on event time',
  })
  @ApiQuery({ name: 'limit', required: false, description: 'Page size (1..200, default 50)' })
  @ApiQuery({ name: 'offset', required: false, description: 'Pagination offset (default 0)' })
  @ApiResponse({
    status: 200,
    description: 'Paginated role-change audit events.',
    schema: {
      type: 'object',
      properties: {
        items: { type: 'array', items: { type: 'object' } },
        total: { type: 'number' },
        limit: { type: 'number' },
        offset: { type: 'number' },
      },
    },
  })
  @ApiResponse({ status: 400, description: 'Invalid userId or date range' })
  @ApiResponse({ status: 403, description: 'Admin role required' })
  async listStaffAudit(
    @Query('userId') userId: string | undefined,
    @Query('from') from: string | undefined,
    @Query('to') to: string | undefined,
    @Query('limit') limit: string | undefined,
    @Query('offset') offset: string | undefined,
    @Req() req: AuthenticatedRequest
  ): Promise<StaffAuditResult> {
    if (!hasStaffPermission(req, 'admin:staff:view')) {
      this.logger.warn(
        `Non-admin user ${privateLogId('actor', req.session.userId)} attempted to read the staff permission audit`
      );
      throw new HttpException(
        { statusCode: 403, error: ErrorCodes.AUTHZ_FORBIDDEN.code, message: 'Admin role required' },
        403
      );
    }

    const auditQuery: StaffAuditQuery = {};
    if (userId !== undefined) auditQuery.userId = userId;
    if (from !== undefined) auditQuery.from = from;
    if (to !== undefined) auditQuery.to = to;
    const parsedLimit = limit !== undefined ? Number.parseInt(limit, 10) : Number.NaN;
    const parsedOffset = offset !== undefined ? Number.parseInt(offset, 10) : Number.NaN;
    if (Number.isFinite(parsedLimit)) auditQuery.limit = parsedLimit;
    if (Number.isFinite(parsedOffset)) auditQuery.offset = parsedOffset;

    return recheckStaffAuthorityAfter(req.session, 'admin:staff:view', () =>
      this.adminService.listStaffAudit(auditQuery)
    );
  }

  /**
   * GET /api/admin/roles
   *
   * Lists all staff roles with their permission sets (T-09.05.01).
   * Roles are grouped by module on the client. Predefined roles are
   * shown read-only; custom role creation is a future extension.
   * Permission: admin or staff with `admin:roles:edit`.
   */
  @Get('roles')
  @ApiOperation({ summary: 'List staff roles and their permissions' })
  @ApiResponse({
    status: 200,
    description: 'List of staff roles with permissions.',
    schema: { type: 'array', items: { type: 'object' } },
  })
  @ApiResponse({ status: 403, description: 'Admin role required' })
  async listRoles(@Req() req: AuthenticatedRequest): Promise<StaffRoleDto[]> {
    if (!hasStaffPermission(req, 'admin:roles:edit')) {
      this.logger.warn(
        `Non-admin user ${privateLogId('actor', req.session.userId)} attempted to list staff roles`
      );
      throw new HttpException(
        { statusCode: 403, error: ErrorCodes.AUTHZ_FORBIDDEN.code, message: 'Admin role required' },
        403
      );
    }
    return this.adminService.listStaffRoles();
  }

  /**
   * GET /api/admin/users/:userId/effective-permissions
   *
   * Resolves the effective permission set for a staff user by taking the union
   * of permissions across their assigned roles (deny-by-default, additive).
   * Platform admins resolve to the wildcard set.
   * Permission: `admin:roles:edit`, matching the role catalogue.
   */
  @Get('users/:userId/effective-permissions')
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({ summary: 'Get effective permissions for a staff user' })
  @ApiParam({ name: 'userId', description: 'Staff user UUID' })
  @ApiResponse({
    status: 200,
    description: 'Effective permissions for the user.',
    schema: { type: 'object' },
  })
  @ApiResponse({ status: 403, description: 'Admin role required' })
  @ApiResponse({ status: 404, description: 'User not found' })
  async getEffectivePermissions(
    @Param('userId') userId: string,
    @Req() req: AuthenticatedRequest
  ): Promise<EffectivePermissionsResult> {
    if (!hasStaffPermission(req, 'admin:roles:edit')) {
      this.logger.warn(
        `Non-admin user ${privateLogId('actor', req.session.userId)} attempted to read effective permissions`
      );
      throw new HttpException(
        { statusCode: 403, error: ErrorCodes.AUTHZ_FORBIDDEN.code, message: 'Admin role required' },
        403
      );
    }
    return this.adminService.getEffectivePermissions(userId, req.session);
  }

  /**
   * GET /api/admin/config/profile-verification-mode
   *
   * Returns the current profile verification mode.
   * Values: 'DISABLED' | 'MANUAL' | 'API'
   */
  @Get('config/profile-verification-mode')
  @ApiOperation({ summary: 'Get profile verification mode' })
  @ApiResponse({
    status: 200,
    description: 'Active verification mode and the saved draft revision.',
    schema: {
      type: 'object',
      required: ['mode', 'version', 'draft'],
      properties: {
        mode: { type: 'string', enum: ['DISABLED', 'MANUAL', 'API'] },
        version: { type: 'integer', minimum: 0 },
        draft: { type: 'string', enum: ['DISABLED', 'MANUAL', 'API'], nullable: true },
      },
    },
  })
  @ApiResponse({ status: 403, description: 'Admin role required' })
  async getProfileVerificationMode(
    @Req() req: AuthenticatedRequest
  ): Promise<VerificationModeConfig> {
    const isAdmin = hasStaffPermission(req, 'admin:config:read');
    if (!isAdmin) {
      this.logger.warn(
        `Non-admin user ${privateLogId('actor', req.session.userId)} attempted to read profile verification mode`
      );
      throw new HttpException(
        { statusCode: 403, error: ErrorCodes.AUTHZ_FORBIDDEN.code, message: 'Admin role required' },
        403
      );
    }
    return this.adminService.getProfileVerificationMode();
  }

  @Get('config/profile-verification-mode/history')
  @Header('Cache-Control', 'private, no-cache, no-store, must-revalidate')
  @ApiOperation({ summary: 'Read audited verification mode activations' })
  @ApiQuery({
    name: 'beforeVersion',
    required: false,
    schema: { type: 'integer', minimum: 1, maximum: 2147483647 },
  })
  @ApiResponse({
    status: 200,
    schema: {
      type: 'object',
      required: ['items', 'nextBeforeVersion'],
      properties: {
        items: {
          type: 'array',
          maxItems: activationPageSize,
          items: {
            type: 'object',
            required: ['id', 'version', 'value'],
            properties: {
              id: { type: 'string', format: 'uuid' },
              version: { type: 'integer', minimum: 1 },
              value: { type: 'string', enum: ['DISABLED', 'MANUAL', 'API'] },
            },
          },
        },
        nextBeforeVersion: { type: 'integer', minimum: 1, nullable: true },
      },
    },
  })
  async getProfileVerificationModeHistory(
    @Query() query: unknown,
    @Req() req: AuthenticatedRequest
  ) {
    if (!hasStaffPermission(req, 'admin:config:read'))
      throw new HttpException({ error: ErrorCodes.AUTHZ_FORBIDDEN.code }, 403);
    const parsed = activationHistoryQuery.safeParse(query);
    if (!parsed.success) throw new InputFieldException(['beforeVersion']);
    return readVerificationModeHistory(req.session, parsed.data.beforeVersion);
  }

  @Put('config/profile-verification-mode')
  @ApiOperation({ summary: 'Save, restore or activate a versioned profile verification draft' })
  @ApiBody({
    schema: {
      oneOf: [
        {
          type: 'object',
          required: ['mode', 'expectedVersion', 'action'],
          additionalProperties: false,
          properties: {
            mode: { type: 'string', enum: ['DISABLED', 'MANUAL', 'API'] },
            expectedVersion: { type: 'integer', minimum: 0, maximum: Number.MAX_SAFE_INTEGER },
            action: { type: 'string', enum: ['draft', 'activate'] },
          },
        },
        {
          type: 'object',
          additionalProperties: false,
          required: ['sourceId', 'expectedVersion', 'action'],
          properties: {
            sourceId: { type: 'string', format: 'uuid' },
            expectedVersion: { type: 'integer', minimum: 0, maximum: Number.MAX_SAFE_INTEGER },
            action: { type: 'string', enum: ['restore'] },
          },
        },
      ],
    },
  })
  @ApiResponse({
    status: 200,
    description: 'Draft saved or activated at the returned revision.',
    schema: {
      type: 'object',
      required: ['mode', 'version', 'draft'],
      properties: {
        mode: { type: 'string', enum: ['DISABLED', 'MANUAL', 'API'] },
        version: { type: 'integer', minimum: 0 },
        draft: { type: 'string', enum: ['DISABLED', 'MANUAL', 'API'], nullable: true },
      },
    },
  })
  @ApiResponse({ status: 400, description: 'Invalid mode, action or revision' })
  @ApiResponse({ status: 409, description: 'Settings changed or the selected draft is stale' })
  @ApiResponse({ status: 503, description: 'Automatic verification has no configured provider' })
  @ApiResponse({ status: 403, description: 'Admin role required' })
  async setProfileVerificationMode(
    @Body() rawBody: unknown,
    @Req() req: AuthenticatedRequest
  ): Promise<VerificationModeConfig> {
    const isAdmin = hasStaffPermission(req, 'admin:config:write');
    if (!isAdmin) {
      this.logger.warn(
        `Non-admin user ${privateLogId('actor', req.session.userId)} attempted to set profile verification mode`
      );
      throw new HttpException(
        { statusCode: 403, error: ErrorCodes.AUTHZ_FORBIDDEN.code, message: 'Admin role required' },
        403
      );
    }

    const restoring =
      rawBody && typeof rawBody === 'object' && 'action' in rawBody && rawBody.action === 'restore';
    const parsed = restoring
      ? restoreVerificationModeSchema.safeParse(rawBody)
      : SetProfileVerificationModeSchema.safeParse(rawBody);
    if (!parsed.success)
      rejectContentFields(parsed.error.issues, restoring ? ['sourceId'] : ['mode']);

    const ip = req.ip ?? req.socket?.remoteAddress ?? 'unknown';
    return this.adminService.setProfileVerificationMode(parsed.data, req.session, ip);
  }

  // ───────────────────────────────────────────────────────────────────────
  // Brand Config (T-09.01.01)
  // ───────────────────────────────────────────────────────────────────────

  /**
   * GET /api/admin/branding/config
   *
   * Returns the active brand configuration for the public-facing UI.
   * Permission: admin or staff with admin:branding:read role.
   */
  @Get('branding/config')
  @ApiOperation({ summary: 'Get active brand configuration' })
  @ApiResponse({
    status: 200,
    description: 'Active brand configuration.',
    schema: { type: 'object' },
  })
  @ApiResponse({ status: 403, description: 'Admin role required' })
  async getActiveBrandConfig(@Req() req: AuthenticatedRequest): Promise<BrandConfigDto> {
    if (!hasStaffPermission(req, 'admin:branding:read')) {
      this.logger.warn(
        `Non-admin user ${privateLogId('actor', req.session.userId)} attempted to read brand config`
      );
      throw new HttpException(
        { statusCode: 403, error: ErrorCodes.AUTHZ_FORBIDDEN.code, message: 'Admin role required' },
        403
      );
    }
    return this.brandConfigService.getActiveConfig(true);
  }

  /**
   * GET /api/admin/branding/configs
   *
   * Lists all brand config versions (draft + active).
   * Permission: admin or staff with admin:branding:read role.
   */
  @Get('branding/configs')
  @ApiOperation({ summary: 'List all brand config versions' })
  @ApiResponse({
    status: 200,
    description: 'List of brand configs.',
    schema: { type: 'array', items: { type: 'object' } },
  })
  @ApiResponse({ status: 403, description: 'Admin role required' })
  async listBrandConfigs(@Req() req: AuthenticatedRequest): Promise<BrandConfigDto[]> {
    if (!hasStaffPermission(req, 'admin:branding:read')) {
      this.logger.warn(
        `Non-admin user ${privateLogId('actor', req.session.userId)} attempted to list brand configs`
      );
      throw new HttpException(
        { statusCode: 403, error: ErrorCodes.AUTHZ_FORBIDDEN.code, message: 'Admin role required' },
        403
      );
    }
    return this.brandConfigService.listConfigs();
  }

  /**
   * PUT /api/admin/branding/config
   *
   * Creates or updates a draft brand config. If no draft exists, creates a new
   * draft version based on the active config. Permission: admin only.
   */
  @Put('branding/config')
  @UseGuards(StepUpGuard)
  @RequiresStepUp()
  @ApiOperation({ summary: 'Upsert draft brand configuration' })
  @ApiZodBody(UpsertBrandConfigSchema)
  @ApiResponse({ status: 200, description: 'Draft config updated.', schema: { type: 'object' } })
  @ApiResponse({ status: 400, description: 'Validation error' })
  @ApiResponse({ status: 403, description: 'Admin role required' })
  async upsertBrandConfig(
    @Body() rawBody: unknown,
    @Req() req: AuthenticatedRequest
  ): Promise<BrandConfigDto> {
    if (!hasStaffPermission(req, 'admin:branding:edit')) {
      this.logger.warn(
        `Non-admin user ${privateLogId('actor', req.session.userId)} attempted to update brand config`
      );
      throw new HttpException(
        { statusCode: 403, error: ErrorCodes.AUTHZ_FORBIDDEN.code, message: 'Admin role required' },
        403
      );
    }

    // Validate with Zod
    const parsed = UpsertBrandConfigSchema.safeParse(rawBody);

    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0];
      throw new HttpException(
        {
          statusCode: 400,
          error: ErrorCodes.VALIDATION_INPUT_INVALID.code,
          message:
            firstIssue?.code === 'unrecognized_keys'
              ? 'Invalid brand config'
              : (firstIssue?.message ?? 'Invalid brand config'),
        },
        400
      );
    }

    return this.brandConfigService.upsertDraft(
      parsed.data.config,
      req.session,
      parsed.data.expectedVersion,
      parsed.data.logoUploadKey,
      parsed.data.faviconUploadKey,
      parsed.data.logoDarkUploadKey
    );
  }

  /**
   * POST /api/admin/branding/activate
   *
   * Activates the current draft config. The previous active config is
   * deactivated and the draft becomes the new active config. Permission: admin only.
   */
  @Post('branding/activate')
  @UseGuards(StepUpGuard)
  @RequiresStepUp()
  @HttpCode(200)
  @ApiOperation({ summary: 'Activate draft brand configuration' })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['draftId', 'expectedVersion'],
      additionalProperties: false,
      properties: {
        draftId: { type: 'string', format: 'uuid' },
        expectedVersion: { type: 'integer', minimum: 1, maximum: 2147483647 },
      },
    },
  })
  @ApiResponse({ status: 409, description: 'The selected draft is stale or already activated.' })
  @ApiResponse({ status: 200, description: 'Draft config activated.', schema: { type: 'object' } })
  @ApiResponse({ status: 400, description: 'No draft config to activate' })
  @ApiResponse({ status: 403, description: 'Admin role required' })
  async activateBrandConfig(
    @Req() req: AuthenticatedRequest,
    @Body() body: unknown
  ): Promise<BrandConfigDto> {
    if (!hasStaffPermission(req, 'admin:branding:edit')) {
      this.logger.warn(
        `Non-admin user ${privateLogId('actor', req.session.userId)} attempted to activate brand config`
      );
      throw new HttpException(
        { statusCode: 403, error: ErrorCodes.AUTHZ_FORBIDDEN.code, message: 'Admin role required' },
        403
      );
    }
    const parsed = z
      .strictObject({
        draftId: z.string().uuid(),
        expectedVersion: z.number().int().min(1).max(2147483647),
      })
      .safeParse(body);
    if (!parsed.success)
      throw new HttpException(
        { statusCode: 400, error: ErrorCodes.VALIDATION_INPUT_INVALID.code },
        400
      );
    return this.brandConfigService.activateDraft(
      req.session.userId,
      parsed.data.draftId,
      parsed.data.expectedVersion
    );
  }

  // ───────────────────────────────────────────────────────────────────────
  // Admin: TOS management (T-09.03.01)
  // ───────────────────────────────────────────────────────────────────────

  /**
   * GET /api/admin/tos/versions
   *
   * Lists all TOS versions (draft + published).
   * Permission: admin or staff with admin:tos:edit role.
   */
  @Get('tos/versions')
  @ApiOperation({ summary: 'List all TOS versions' })
  @ApiResponse({ status: 200, description: 'List of TOS versions.' })
  @ApiResponse({ status: 403, description: 'Admin role required' })
  async listTosVersions(@Req() req: AuthenticatedRequest) {
    if (!hasStaffPermission(req, 'admin:tos:edit')) {
      this.logger.warn(
        `Non-admin user ${privateLogId('actor', req.session.userId)} attempted to list TOS versions`
      );
      throw new HttpException(
        { statusCode: 403, error: ErrorCodes.AUTHZ_FORBIDDEN.code, message: 'Admin role required' },
        403
      );
    }
    return recheckStaffAuthorityAfter(req.session, 'admin:tos:edit', () =>
      this.tosService.listVersions()
    );
  }

  /**
   * GET /api/admin/tos/versions/:id
   *
   * Get a specific TOS version by ID.
   */
  @Get('tos/versions/:id')
  @ApiOperation({ summary: 'Get a TOS version by ID' })
  @ApiResponse({ status: 400, description: 'Invalid version UUID' })
  @ApiParam({ name: 'id', description: 'TOS version UUID' })
  @ApiResponse({ status: 200, description: 'TOS version details.' })
  @ApiResponse({ status: 404, description: 'Version not found' })
  async getTosVersion(
    @Param('id') id: string,
    @Req() req: AuthenticatedRequest
  ): Promise<TosVersionDetail> {
    if (!hasStaffPermission(req, 'admin:tos:edit')) {
      throw new HttpException(
        { statusCode: 403, error: ErrorCodes.AUTHZ_FORBIDDEN.code, message: 'Admin role required' },
        403
      );
    }
    if (!z.string().uuid().safeParse(id).success)
      throw new HttpException({ error: ErrorCodes.VALIDATION_INPUT_INVALID.code }, 400);
    return recheckStaffAuthorityAfter(req.session, 'admin:tos:edit', () =>
      this.tosService.getVersion(id)
    );
  }

  /**
   * POST /api/admin/tos/versions
   *
   * Creates a new draft TOS version.
   * Only one draft can exist at a time.
   */
  @Post('tos/versions')
  @HttpCode(201)
  @ApiOperation({ summary: 'Create a new draft TOS version' })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['versionId', 'contentFa', 'contentEn'],
      additionalProperties: false,
      properties: {
        versionId: {
          type: 'string',
          minLength: 1,
          maxLength: 50,
          description: 'Human-readable version ID, e.g. "v2"',
        },
        contentFa: {
          type: 'string',
          maxLength: TERMS_CONTENT_MAX_LENGTH,
          description: 'Persian TOS content (Markdown)',
        },
        contentEn: {
          type: 'string',
          maxLength: TERMS_CONTENT_MAX_LENGTH,
          description: 'English TOS content (Markdown)',
        },
      },
    },
  })
  @ApiResponse({ status: 201, description: 'Draft TOS version created.' })
  @ApiResponse({ status: 400, description: 'Validation error' })
  @ApiResponse({ status: 409, description: 'Draft or version ID already exists' })
  async createTosVersion(
    @Body() rawBody: unknown,
    @Req() req: AuthenticatedRequest
  ): Promise<TosVersionDetail> {
    if (!hasStaffPermission(req, 'admin:tos:edit')) {
      throw new HttpException(
        { statusCode: 403, error: ErrorCodes.AUTHZ_FORBIDDEN.code, message: 'Admin role required' },
        403
      );
    }

    const schema = z.strictObject({
      versionId: z
        .string()
        .min(1)
        .max(50)
        .refine((value) => !!value.trim()),
      contentFa: termsContent,
      contentEn: termsContent,
    });

    const parsed = schema.safeParse(rawBody);
    if (!parsed.success) {
      rejectContentFields(parsed.error.issues, ['versionId', 'contentFa', 'contentEn']);
    }

    return this.tosService.createVersion(
      parsed.data,
      req.session,
      req.ip ?? req.socket?.remoteAddress ?? 'unknown'
    );
  }

  /**
   * PUT /api/admin/tos/versions/:id
   *
   * Updates a draft TOS version. Only draft versions can be updated.
   */
  @Put('tos/versions/:id')
  @ApiOperation({ summary: 'Update a draft TOS version' })
  @ApiParam({ name: 'id', description: 'TOS version UUID' })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['expectedRevision'],
      additionalProperties: false,
      properties: {
        expectedRevision: { type: 'string', pattern: '^[a-f0-9]{64}$' },
        versionId: {
          type: 'string',
          minLength: 1,
          maxLength: 50,
          description: 'Human-readable version ID',
        },
        contentFa: {
          type: 'string',
          maxLength: TERMS_CONTENT_MAX_LENGTH,
          description: 'Persian TOS content (Markdown)',
        },
        contentEn: {
          type: 'string',
          maxLength: TERMS_CONTENT_MAX_LENGTH,
          description: 'English TOS content (Markdown)',
        },
      },
    },
  })
  @ApiResponse({ status: 200, description: 'Draft TOS version updated.' })
  @ApiResponse({ status: 400, description: 'Version is not a draft' })
  @ApiResponse({ status: 404, description: 'Version not found' })
  @ApiResponse({ status: 409, description: 'Draft changed since it was opened' })
  async updateTosVersion(
    @Param('id') id: string,
    @Body() rawBody: unknown,
    @Req() req: AuthenticatedRequest
  ): Promise<TosVersionDetail> {
    if (!hasStaffPermission(req, 'admin:tos:edit')) {
      throw new HttpException(
        { statusCode: 403, error: ErrorCodes.AUTHZ_FORBIDDEN.code, message: 'Admin role required' },
        403
      );
    }

    const schema = z.strictObject({
      expectedRevision: z.string().regex(/^[a-f0-9]{64}$/),
      versionId: z
        .string()
        .min(1)
        .max(50)
        .refine((value) => !!value.trim())
        .optional(),
      contentFa: termsContent.optional(),
      contentEn: termsContent.optional(),
    });

    const parsed = schema.safeParse(rawBody);
    if (!parsed.success) {
      rejectContentFields(parsed.error.issues, ['versionId', 'contentFa', 'contentEn']);
    }

    // Filter to only defined fields for the service call
    const updateFields: Record<string, unknown> = {};
    if (parsed.data.versionId !== undefined) updateFields.versionId = parsed.data.versionId;
    if (parsed.data.contentFa !== undefined) updateFields.contentFa = parsed.data.contentFa;
    if (parsed.data.contentEn !== undefined) updateFields.contentEn = parsed.data.contentEn;

    // At least one field must be provided
    if (Object.keys(updateFields).length === 0) {
      throw new HttpException(
        {
          statusCode: 400,
          error: ErrorCodes.VALIDATION_INPUT_INVALID.code,
          message: 'At least one field must be provided',
        },
        400
      );
    }

    updateFields.expectedRevision = parsed.data.expectedRevision;
    return this.tosService.updateVersion(
      id,
      updateFields as UpdateTosVersionFields,
      req.session,
      req.ip ?? req.socket?.remoteAddress ?? 'unknown'
    );
  }

  /**
   * POST /api/admin/tos/versions/:id/publish
   *
   * Publishes a draft TOS version.
   * Every publication becomes active. Major changes require renewed consent;
   * minor corrections preserve consent to the current material version.
   */
  @Post('tos/versions/:id/publish')
  @HttpCode(200)
  @ApiOperation({ summary: 'Publish a draft TOS version' })
  @ApiParam({ name: 'id', description: 'TOS version UUID' })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['changeType', 'expectedRevision'],
      additionalProperties: false,
      properties: {
        expectedRevision: {
          type: 'string',
          pattern: '^[a-f0-9]{64}$',
          description: 'Revision of the previewed draft',
        },
        changeType: {
          type: 'string',
          enum: ['major', 'minor'],
          description: 'Material change (major) → triggers re-acceptance',
        },
      },
    },
  })
  @ApiResponse({ status: 200, description: 'TOS version published.' })
  @ApiResponse({ status: 400, description: 'Version is not a draft' })
  @ApiResponse({ status: 404, description: 'Version not found' })
  @ApiResponse({ status: 409, description: 'Draft changed since preview' })
  async publishTosVersion(
    @Param('id') id: string,
    @Body() rawBody: unknown,
    @Req() req: AuthenticatedRequest
  ): Promise<TosVersionDetail> {
    if (!hasStaffPermission(req, 'admin:tos:edit')) {
      throw new HttpException(
        { statusCode: 403, error: ErrorCodes.AUTHZ_FORBIDDEN.code, message: 'Admin role required' },
        403
      );
    }

    const schema = z.strictObject({
      changeType: z.enum(['major', 'minor']),
      expectedRevision: z.string().regex(/^[a-f0-9]{64}$/),
    });

    const parsed = schema.safeParse(rawBody);
    if (!parsed.success) {
      throw new HttpException(
        { statusCode: 400, error: ErrorCodes.VALIDATION_INPUT_INVALID.code },
        400
      );
    }

    return this.tosService.publishVersion(
      id,
      parsed.data,
      req.session,
      req.ip ?? req.socket?.remoteAddress ?? 'unknown'
    );
  }

  /**
   * DELETE /api/admin/tos/versions/:id
   *
   * Discards a draft TOS version. Published versions cannot be deleted.
   */
  @Delete('tos/versions/:id')
  @HttpCode(204)
  @ApiQuery({ name: 'expectedRevision', required: true, type: String })
  @ApiResponse({ status: 409, description: 'Draft changed since it was opened' })
  @ApiOperation({ summary: 'Delete (discard) a draft TOS version' })
  @ApiParam({ name: 'id', description: 'TOS version UUID' })
  @ApiBody({ required: false, schema: { type: 'object', additionalProperties: false } })
  @ApiResponse({ status: 204, description: 'Draft discarded.' })
  @ApiResponse({ status: 400, description: 'Invalid discard request or published version' })
  @ApiResponse({ status: 404, description: 'Version not found' })
  async deleteTosVersion(
    @Param('id') id: string,
    @Req() req: AuthenticatedRequest,
    @Query('expectedRevision') expectedRevision: string,
    @Body() body?: unknown
  ): Promise<void> {
    if (!hasStaffPermission(req, 'admin:tos:edit')) {
      throw new HttpException(
        { statusCode: 403, error: ErrorCodes.AUTHZ_FORBIDDEN.code, message: 'Admin role required' },
        403
      );
    }

    assertEmptyCommandBody(body);
    if (!/^[a-f0-9]{64}$/.test(expectedRevision ?? ''))
      throw new HttpException(
        { statusCode: 400, error: ErrorCodes.VALIDATION_INPUT_INVALID.code },
        400
      );
    await this.tosService.deleteVersion(
      id,
      req.session,
      req.ip ?? req.socket?.remoteAddress ?? 'unknown',
      expectedRevision
    );
  }

  // ───────────────────────────────────────────────────────────────────────
  // Admin: Notification Templates (T-09.04.01)
  // ───────────────────────────────────────────────────────────────────────

  /**
   * GET /api/admin/notifications/templates
   *
   * Lists all notification templates with optional filtering by
   * event key, locale, channel, or status. Unfiltered reads include archived versions.
   * Permission: admin:notifications:edit.
   */
  @Get('notifications/templates')
  @ApiOperation({ summary: 'List all notification template versions' })
  @ApiQuery({
    name: 'eventKey',
    required: false,
    description: 'Exact event key; whitespace around a key is trimmed.',
    schema: { type: 'string', maxLength: 100, pattern: '^\\s*\\S+\\s*$' },
  })
  @ApiQuery({ name: 'locale', required: false, enum: ['fa', 'en'] })
  @ApiQuery({ name: 'channel', required: false, enum: ['email', 'sms', 'in_app'] })
  @ApiQuery({
    name: 'status',
    required: false,
    enum: ['draft', 'active', 'archived'],
    description: 'Omit to include all statuses.',
  })
  @ApiResponse({ status: 400, description: 'Invalid event key.' })
  @ApiResponse({
    status: 200,
    description: 'List of notification templates.',
    schema: { type: 'array', items: { type: 'object' } },
  })
  @ApiResponse({ status: 403, description: 'Admin role required' })
  async listNotificationTemplates(
    @Query('locale') locale: string | undefined,
    @Query('channel') channel: string | undefined,
    @Query('status') status: string | undefined,
    @Req() req: AuthenticatedRequest,
    @Query('eventKey') eventKey?: unknown
  ): Promise<NotificationTemplateResult[]> {
    this.assertNotificationPermission(req);

    const options: PageTemplatesOptions = {};
    if (eventKey !== undefined && eventKey !== '') {
      const key = parseTemplateEventKey(eventKey);
      if (!key) throw new InputFieldException(['eventKey']);
      options.eventKey = key;
    }
    if (locale === 'fa' || locale === 'en') options.locale = locale;
    if (channel === 'email' || channel === 'sms' || channel === 'in_app') options.channel = channel;
    if (status === 'draft' || status === 'active' || status === 'archived') options.status = status;

    return recheckStaffAuthorityAfter(req.session, 'admin:notifications:edit', () =>
      this.notificationTemplateService.list(options)
    );
  }

  /**
   * GET /api/admin/notifications/templates/:id
   *
   * Get a specific notification template by ID.
   */
  @Get('notifications/templates/:id')
  @ApiOperation({ summary: 'Get a notification template by ID' })
  @ApiParam({ name: 'id', description: 'Notification template UUID' })
  @ApiResponse({
    status: 200,
    description: 'Notification template details.',
    schema: { type: 'object' },
  })
  @ApiResponse({ status: 404, description: 'Template not found' })
  async getNotificationTemplate(
    @Param('id') id: string,
    @Req() req: AuthenticatedRequest
  ): Promise<NotificationTemplateResult> {
    this.assertNotificationPermission(req);
    return recheckStaffAuthorityAfter(req.session, 'admin:notifications:edit', () =>
      this.notificationTemplateService.getById(id)
    );
  }

  /**
   * POST /api/admin/notifications/templates
   *
   * Creates a new draft notification template.
   * Each event_key+channel+locale combination can have at most one template.
   */
  @Post('notifications/templates')
  @HttpCode(201)
  @UseGuards(StepUpGuard)
  @RequiresStepUp()
  @ApiOperation({ summary: 'Create a new draft notification template' })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['eventKey', 'channel', 'locale', 'bodyTemplate'],
      additionalProperties: false,
      properties: {
        eventKey: {
          type: 'string',
          minLength: 1,
          maxLength: 100,
          description: 'Event key, e.g. "profile_verified"',
        },
        channel: { type: 'string', enum: ['email', 'sms', 'in_app'] },
        locale: { type: 'string', enum: ['fa', 'en'] },
        subject: {
          type: 'string',
          maxLength: 200,
          nullable: true,
          description: 'Email subject (email channel only)',
        },
        bodyTemplate: {
          type: 'string',
          maxLength: NOTIFICATION_TEMPLATE_BODY_LIMIT,
          description: 'Template body with {{variable}} placeholders',
        },
        variables: templateVariablesOpenApi,
      },
    },
  })
  @ApiResponse({ status: 201, description: 'Draft template created.' })
  @ApiResponse({ status: 400, description: 'Validation error' })
  @ApiResponse({
    status: 409,
    description: 'Template already exists for this event+channel+locale',
  })
  async createNotificationTemplate(
    @Body() rawBody: unknown,
    @Req() req: AuthenticatedRequest
  ): Promise<NotificationTemplateResult> {
    this.assertNotificationPermission(req);

    const schema = z.strictObject({
      eventKey: z.string().min(1).max(100),
      channel: z.enum(['email', 'sms', 'in_app']),
      locale: z.enum(['fa', 'en']),
      subject: z.string().max(200).nullable().optional(),
      bodyTemplate: templateBody,
      variables: templateVariables.default([]),
    });

    const parsed = schema.safeParse(rawBody);
    if (!parsed.success) {
      const names = ['eventKey', 'channel', 'locale', 'subject', 'bodyTemplate', 'variables'];
      const fields = [
        ...new Set(
          parsed.error.issues
            .map((issue) => issue.path[0])
            .filter((name): name is string => typeof name === 'string' && names.includes(name))
        ),
      ];
      if (fields.length) throw new InputFieldException(fields);
      throw new HttpException(
        { statusCode: 400, error: ErrorCodes.VALIDATION_INPUT_INVALID.code },
        400
      );
    }

    const input: CreateNotificationTemplateInput = {
      eventKey: parsed.data.eventKey,
      channel: parsed.data.channel,
      locale: parsed.data.locale,
      subject: parsed.data.subject ?? null,
      bodyTemplate: parsed.data.bodyTemplate,
      variables: parsed.data.variables,
    };

    return this.notificationTemplateService.create(input, req.session);
  }

  /**
   * PUT /api/admin/notifications/templates/:id
   *
   * Updates a draft notification template. Only draft templates can be updated.
   */
  @Put('notifications/templates/:id')
  @UseGuards(StepUpGuard)
  @RequiresStepUp()
  @ApiOperation({ summary: 'Update a draft notification template' })
  @ApiParam({ name: 'id', description: 'Notification template UUID' })
  @ApiBody({
    schema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        subject: { type: 'string', maxLength: 200, nullable: true, description: 'Email subject' },
        bodyTemplate: {
          type: 'string',
          maxLength: NOTIFICATION_TEMPLATE_BODY_LIMIT,
          description: 'Template body',
        },
        variables: templateVariablesOpenApi,
      },
    },
  })
  @ApiResponse({ status: 200, description: 'Draft template updated.' })
  @ApiResponse({ status: 400, description: 'Template is not a draft' })
  @ApiResponse({ status: 404, description: 'Template not found' })
  async updateNotificationTemplate(
    @Param('id') id: string,
    @Body() rawBody: unknown,
    @Req() req: AuthenticatedRequest
  ): Promise<NotificationTemplateResult> {
    this.assertNotificationPermission(req);

    const schema = z.strictObject({
      subject: z.string().max(200).nullable().optional(),
      bodyTemplate: templateBody.optional(),
      variables: templateVariables.optional(),
    });

    const parsed = schema.safeParse(rawBody);
    if (!parsed.success) {
      const names = ['eventKey', 'channel', 'locale', 'subject', 'bodyTemplate', 'variables'];
      const fields = [
        ...new Set(
          parsed.error.issues
            .map((issue) => issue.path[0])
            .filter((name): name is string => typeof name === 'string' && names.includes(name))
        ),
      ];
      if (fields.length) throw new InputFieldException(fields);
      throw new HttpException(
        { statusCode: 400, error: ErrorCodes.VALIDATION_INPUT_INVALID.code },
        400
      );
    }

    // At least one field must be provided
    const hasChanges =
      parsed.data.subject !== undefined ||
      parsed.data.bodyTemplate !== undefined ||
      parsed.data.variables !== undefined;

    if (!hasChanges) {
      throw new HttpException(
        {
          statusCode: 400,
          error: ErrorCodes.VALIDATION_INPUT_INVALID.code,
          message: 'At least one field must be provided',
        },
        400
      );
    }

    const input: Record<string, unknown> = {};
    if (parsed.data.subject !== undefined) input.subject = parsed.data.subject;
    if (parsed.data.bodyTemplate !== undefined) input.bodyTemplate = parsed.data.bodyTemplate;
    if (parsed.data.variables !== undefined) input.variables = parsed.data.variables;

    return this.notificationTemplateService.update(id, input, req.session);
  }

  /**
   * POST /api/admin/notifications/templates/:id/publish
   *
   * Publishes a draft notification template, making it the active template
   * for its event_key+channel+locale combination.
   */
  @Post('notifications/templates/:id/publish')
  @HttpCode(200)
  @UseGuards(StepUpGuard)
  @RequiresStepUp()
  @ApiOperation({ summary: 'Publish a draft notification template' })
  @ApiParam({ name: 'id', description: 'Notification template UUID' })
  @ApiBody({ required: false, schema: { type: 'object', additionalProperties: false } })
  @ApiResponse({ status: 200, description: 'Template published.' })
  @ApiResponse({
    status: 400,
    description: 'Invalid publish request, draft content, or missing email subject',
  })
  @ApiResponse({ status: 404, description: 'Template not found' })
  async publishNotificationTemplate(
    @Param('id') id: string,
    @Req() req: AuthenticatedRequest,
    @Body() body?: unknown
  ): Promise<NotificationTemplateResult> {
    this.assertNotificationPermission(req);
    assertEmptyCommandBody(body);
    return this.notificationTemplateService.publish(id, req.session);
  }

  /**
   * POST /api/admin/notifications/templates/:id/unpublish
   *
   * Unpublishes an active notification template, reverting it to draft.
   */
  @Post('notifications/templates/:id/unpublish')
  @HttpCode(200)
  @UseGuards(StepUpGuard)
  @RequiresStepUp()
  @ApiOperation({ summary: 'Unpublish an active notification template' })
  @ApiParam({ name: 'id', description: 'Notification template UUID' })
  @ApiBody({ required: false, schema: { type: 'object', additionalProperties: false } })
  @ApiResponse({ status: 200, description: 'Template unpublished.' })
  @ApiResponse({ status: 400, description: 'Unexpected request body or template is not active' })
  @ApiResponse({ status: 404, description: 'Template not found' })
  async unpublishNotificationTemplate(
    @Param('id') id: string,
    @Req() req: AuthenticatedRequest,
    @Body() body?: unknown
  ): Promise<NotificationTemplateResult> {
    this.assertNotificationPermission(req);
    assertEmptyCommandBody(body);
    return this.notificationTemplateService.unpublish(id, req.session);
  }

  /**
   * DELETE /api/admin/notifications/templates/:id
   *
   * Deletes a draft notification template. Active templates must be
   * unpublished first.
   */
  @Delete('notifications/templates/:id')
  @HttpCode(204)
  @UseGuards(StepUpGuard)
  @RequiresStepUp()
  @ApiOperation({ summary: 'Delete a draft notification template' })
  @ApiParam({ name: 'id', description: 'Notification template UUID' })
  @ApiBody({ required: false, schema: { type: 'object', additionalProperties: false } })
  @ApiResponse({ status: 204, description: 'Template deleted.' })
  @ApiResponse({ status: 400, description: 'Unexpected request body or active template' })
  @ApiResponse({ status: 404, description: 'Template not found' })
  async deleteNotificationTemplate(
    @Param('id') id: string,
    @Req() req: AuthenticatedRequest,
    @Body() body?: unknown
  ): Promise<void> {
    this.assertNotificationPermission(req);
    assertEmptyCommandBody(body);
    await this.notificationTemplateService.delete(id, req.session);
  }

  /**
   * POST /api/admin/notifications/templates/preview
   *
   * Renders a template body against allow-listed variables with sample data,
   * without persisting anything. Used by the frontend preview pane.
   * Permission: admin:notifications:edit.
   */
  @Post('notifications/templates/preview')
  @HttpCode(200)
  @UseGuards(StepUpGuard)
  @RequiresStepUp()
  @ApiOperation({ summary: 'Preview a rendered notification template body' })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['bodyTemplate'],
      additionalProperties: false,
      properties: {
        channel: {
          type: 'string',
          enum: ['email', 'sms', 'in_app'],
          description:
            'Email previews include active branding; omitted preserves the generic body preview.',
        },
        locale: {
          type: 'string',
          enum: ['fa', 'en'],
          description: 'Email reading direction; defaults to en.',
        },
        bodyTemplate: {
          type: 'string',
          maxLength: NOTIFICATION_TEMPLATE_BODY_LIMIT,
          description: 'Template body with {{variable}} placeholders',
        },
        variables: templateVariablesOpenApi,
        sampleData: {
          type: 'object',
          maxProperties: TEMPLATE_MAX_VARIABLES,
          additionalProperties: { type: 'string', maxLength: TEMPLATE_SAMPLE_MAX_LENGTH },
          description: 'Optional sample values keyed by variable name',
        },
      },
    },
  })
  @ApiResponse({ status: 200, description: 'Rendered template body.' })
  @ApiResponse({ status: 400, description: 'Template validation error' })
  @ApiResponse({ status: 403, description: 'Admin role required' })
  async previewNotificationTemplateBody(
    @Body() rawBody: unknown,
    @Req() req: AuthenticatedRequest
  ): Promise<RenderedTemplate> {
    this.assertNotificationPermission(req);

    const schema = z.strictObject({
      channel: z.enum(['email', 'sms', 'in_app']).optional(),
      locale: z.enum(['fa', 'en']).optional(),
      bodyTemplate: templateBody,
      variables: templateVariables.default([]),
      sampleData: z
        .record(templateVariableName, z.string().max(TEMPLATE_SAMPLE_MAX_LENGTH))
        .refine((values) => Object.keys(values).length <= TEMPLATE_MAX_VARIABLES)
        .optional(),
    });

    const parsed = schema.safeParse(rawBody);
    if (!parsed.success) {
      throw new HttpException(
        { statusCode: 400, error: ErrorCodes.VALIDATION_INPUT_INVALID.code },
        400
      );
    }

    return this.notificationTemplateService.previewFromBody(
      parsed.data.bodyTemplate,
      parsed.data.variables,
      parsed.data.sampleData,
      {
        ...(parsed.data.channel ? { channel: parsed.data.channel } : {}),
        ...(parsed.data.locale ? { locale: parsed.data.locale } : {}),
      }
    );
  }

  /**
   * POST /api/admin/notifications/templates/:id/test-send
   *
   * Renders a template and delivers it to the admin's own verified destination
   * (or an allow-listed dev test address). The destination must belong to the
   * acting admin's contact (users.email/mobile/username) or match
   * TEST_SEND_ALLOWLIST (dev/test only) — see T-05.04.04. When no destination
   * is supplied, only an in-app template can use the admin's own inbox.
   * Email and SMS use their configured provider and require a destination.
   * Permission: admin:notifications:edit.
   */
  @Post('notifications/templates/:id/test-send')
  @HttpCode(200)
  @UseGuards(StepUpGuard)
  @RequiresStepUp()
  @ApiOperation({ summary: 'Test-send a rendered notification template' })
  @ApiParam({ name: 'id', description: 'Notification template UUID' })
  @ApiBody({
    schema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        destination: {
          type: 'string',
          maxLength: 320,
          description:
            'Verified destination (email or phone) belonging to the admin, or an allow-listed dev test address',
        },
      },
    },
  })
  @ApiResponse({ status: 200, description: 'Test message delivered.' })
  @ApiResponse({
    status: 403,
    description: 'Destination not owned / not allow-listed, or admin role required',
  })
  @ApiResponse({ status: 404, description: 'Template not found' })
  async testSendNotificationTemplate(
    @Param('id') id: string,
    @Body() rawBody: unknown,
    @Req() req: AuthenticatedRequest
  ): Promise<{
    ok: boolean;
    destination: 'in_app' | 'email' | 'sms';
    lastTestStatus: 'delivered' | 'failed';
  }> {
    this.assertNotificationPermission(req);

    const parsed = z
      .strictObject({
        destination: z.string().trim().max(320).optional(),
      })
      .safeParse(rawBody === undefined ? {} : rawBody);
    if (!parsed.success) {
      throw new HttpException(
        { statusCode: 400, error: ErrorCodes.VALIDATION_INPUT_INVALID.code },
        400
      );
    }

    const destination = parsed.data.destination;
    return this.notificationTemplateService.testSend(
      id,
      req.session,
      destination !== undefined ? { destination } : undefined
    );
  }

  /**
   * GET /api/admin/notifications/delivery-logs
   *
   * Lists delivery-attempt log rows written by the worker (E-05, T-05.01.05).
   * Filterable by notification id, channel, and status; newest-first with
   * limit + offset pagination. Read-only: the append-only delivery log is
   * written exclusively by the outbox worker.
   * Permission: admin:jobs:view in staff context.
   */
  @Get('notifications/delivery-logs')
  @ApiOperation({ summary: 'List notification delivery logs (admin)' })
  @ApiQuery({ name: 'notificationId', required: false, type: String })
  @ApiQuery({ name: 'channel', required: false, enum: ['in_app', 'email', 'sms'] })
  @ApiQuery({
    name: 'status',
    required: false,
    enum: ['delivered', 'failed', 'sending', 'unknown'],
  })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  @ApiQuery({ name: 'offset', required: false, type: Number })
  @ApiResponse({
    status: 200,
    description: 'List of delivery log rows.',
    schema: { type: 'array', items: { type: 'object' } },
  })
  @ApiResponse({ status: 403, description: 'Admin role required' })
  async listDeliveryLogs(
    @Req() req: AuthenticatedRequest,
    @Query('notificationId') notificationId?: string,
    @Query('channel') channel?: 'in_app' | 'email' | 'sms',
    @Query('status') status?: 'delivered' | 'failed' | 'sending' | 'unknown',
    @Query('limit') limit?: string,
    @Query('offset') offset?: string
  ) {
    if (!hasStaffPermission(req, 'admin:jobs:view')) {
      this.logger.warn(
        `Non-admin user ${privateLogId('actor', req.session.userId)} attempted to read delivery logs`
      );
      throw new HttpException(
        { statusCode: 403, error: ErrorCodes.AUTHZ_FORBIDDEN.code, message: 'Admin role required' },
        403
      );
    }
    const options: {
      notificationId?: string;
      channel?: 'in_app' | 'email' | 'sms';
      status?: 'delivered' | 'failed' | 'sending' | 'unknown';
      limit?: number;
      offset?: number;
    } = {};
    if (notificationId) {
      const parsedId = z.guid().safeParse(notificationId);
      if (!parsedId.success)
        throw new HttpException({ error: ErrorCodes.VALIDATION_INPUT_INVALID.code }, 400);
      options.notificationId = parsedId.data;
    }
    if (channel) options.channel = channel;
    if (status) options.status = status;
    const parsedLimit = limit !== undefined ? parseInt(limit, 10) : NaN;
    const parsedOffset = offset !== undefined ? parseInt(offset, 10) : NaN;
    // Ignore non-numeric limit/offset so malformed queries fall back to the
    // service defaults instead of producing a NaN SQL binding (500 today).
    if (Number.isFinite(parsedLimit)) options.limit = parsedLimit;
    if (Number.isFinite(parsedOffset)) options.offset = parsedOffset;
    return this.notificationsService.findDeliveryLogs(options, req.session);
  }

  // ───────────────────────────────────────────────────────────────────────
  // Delivery-window config (E-05, T-05.03.03)
  // ───────────────────────────────────────────────────────────────────────

  /**
   * GET /api/admin/config/delivery-window
   *
   * Returns the current admin-configurable delivery window as
   * `{ timezone, startHour, endHour }`. Falls back to the default
   * 09:00–21:00 Asia/Tehran window when no value is persisted.
   * Permission: `admin:notification-providers:edit`.
   */
  @Get('config/delivery-window')
  @ApiOperation({ summary: 'Get the delivery window configuration (admin)' })
  @ApiResponse({
    status: 200,
    description: 'Current delivery window config.',
    schema: {
      type: 'object',
      properties: {
        timezone: { type: 'string', example: 'Asia/Tehran' },
        startHour: { type: 'number', example: 9 },
        endHour: { type: 'number', example: 21 },
      },
    },
  })
  @ApiResponse({ status: 403, description: 'Admin role required' })
  async getDeliveryWindow(@Req() req: AuthenticatedRequest) {
    this.assertNotificationDeliveryEditPermission(req);
    return this.adminService.getDeliveryWindowConfig();
  }

  /**
   * PUT /api/admin/config/delivery-window
   *
   * Persists a new delivery window. Body: `{ timezone, start_hour, end_hour }`.
   * Validated server-side: start < end, length >= 4 hours, valid IANA timezone.
   * Changes take effect for newly-scheduled messages; already-scheduled
   * messages keep their original timing (per story T-05.03.03).
   * Permission: `admin:notification-providers:edit` (T-09.06.03).
   *
   * Current session, CSRF and step-up are checked inside the transaction and before commit.
   */
  @Put('config/delivery-window')
  @ApiOperation({ summary: 'Update the delivery window configuration (admin)' })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['timezone', 'start_hour', 'end_hour'],
      additionalProperties: false,
      properties: {
        timezone: { type: 'string', minLength: 1, maxLength: 128, example: 'Asia/Tehran' },
        start_hour: { type: 'number', example: 9, minimum: 0, maximum: 1439 / 60 },
        end_hour: { type: 'number', example: 21, minimum: 0, maximum: 1439 / 60 },
      },
    },
  })
  @ApiResponse({
    status: 200,
    description: 'Delivery window updated.',
    schema: {
      type: 'object',
      properties: {
        timezone: { type: 'string' },
        startHour: { type: 'number' },
        endHour: { type: 'number' },
      },
    },
  })
  @ApiResponse({ status: 400, description: 'Validation error' })
  @ApiResponse({ status: 403, description: 'Admin role required' })
  async setDeliveryWindow(@Body() rawBody: unknown, @Req() req: AuthenticatedRequest) {
    this.assertNotificationDeliveryEditPermission(req);
    const ip = req.ip ?? req.socket?.remoteAddress ?? 'unknown';
    return this.adminService.setDeliveryWindowConfig(rawBody, req.session, ip);
  }

  /**
   * Permission gate for financial threshold configuration (S-09.07).
   *
   * The S-09.07 dual-approval/financial-threshold surface (T-09.07.01) is
   * protected by the `admin:financial:edit` capability. Capabilities are read from current database roles.  Centralized here as a single enforcement
   * point so the whole S-09.07 surface uses one check.
   */
  private assertFinancialThresholdPermission(req: AuthenticatedRequest): void {
    if (!hasStaffPermission(req, 'admin:financial:edit')) {
      throw new HttpException(
        {
          statusCode: 403,
          error: ErrorCodes.AUTHZ_FORBIDDEN.code,
          message: 'Admin role required to manage financial threshold configuration',
        },
        403
      );
    }
  }

  /**
   * GET /api/admin/config/dual-approval-threshold
   *
   * Returns the current admin-configurable dual-approval threshold as
   * `{ thresholdIrR }`. Falls back to `{ thresholdIrR: 0 }` (dual approval
   * disabled) when no value is persisted.
   * Permission: `admin:financial:edit`.
   */
  @Get('config/dual-approval-threshold')
  @ApiOperation({ summary: 'Get the dual-approval threshold configuration (admin)' })
  @ApiResponse({
    status: 200,
    description: 'Current dual-approval threshold config.',
    schema: {
      type: 'object',
      properties: {
        thresholdIrR: { type: 'number', example: 500000000 },
      },
    },
  })
  @ApiResponse({ status: 403, description: 'Admin role required' })
  async getDualApprovalThreshold(@Req() req: AuthenticatedRequest) {
    this.assertFinancialThresholdPermission(req);
    return this.adminService.getDualApprovalThresholdConfig();
  }

  @Get('config/dual-approval-threshold/rollback-history')
  @ApiOperation({
    summary: 'Read dual-approval threshold revisions and the current recovery draft',
  })
  @ApiQuery({ name: 'beforeVersion', required: false, type: Number })
  @ApiResponse({ status: 200, description: 'Recovery history and current draft' })
  @ApiResponse({ status: 400, description: 'Invalid history cursor' })
  @ApiResponse({ status: 403, description: 'Financial settings permission required' })
  async dualApprovalThresholdRecoveryHistory(
    @Query() raw: unknown,
    @Req() req: AuthenticatedRequest
  ) {
    this.assertFinancialThresholdPermission(req);
    const parsed = activationHistoryQuery.safeParse(raw);
    if (!parsed.success) throw new BadRequestException('Invalid recovery history query');
    return this.adminService.getDualApprovalThresholdRecovery(
      req.session,
      parsed.data.beforeVersion
    );
  }

  @Post('config/dual-approval-threshold/rollback-draft')
  @UseGuards(StepUpGuard)
  @RequiresStepUp()
  @ApiOperation({ summary: 'Prepare a dual-approval threshold recovery draft' })
  @ApiZodBody(stageRecoveryDraft)
  @ApiResponse({ status: 201, description: 'Reviewed revision placed in the recovery draft' })
  @ApiResponse({ status: 400, description: 'Invalid draft request' })
  @ApiResponse({
    status: 403,
    description: 'Financial settings permission and recent OTP required',
  })
  @ApiResponse({ status: 404, description: 'Eligible source revision not found' })
  @ApiResponse({ status: 409, description: 'Active version changed' })
  async stageDualApprovalThresholdRecovery(@Body() raw: unknown, @Req() req: AuthenticatedRequest) {
    this.assertFinancialThresholdPermission(req);
    const parsed = stageRecoveryDraft.safeParse(raw);
    if (!parsed.success) throw new BadRequestException('Invalid recovery draft request');
    return this.adminService.stageDualApprovalThresholdRecovery(
      parsed.data,
      req.session,
      req.ip ?? 'unknown'
    );
  }

  @Post('config/dual-approval-threshold/rollback-activate')
  @UseGuards(StepUpGuard)
  @RequiresStepUp()
  @HttpCode(200)
  @ApiOperation({ summary: 'Activate the reviewed dual-approval threshold as a new revision' })
  @ApiZodBody(activateRecoveryDraft)
  @ApiResponse({ status: 200, description: 'Activated threshold and recovery draft receipt' })
  @ApiResponse({ status: 400, description: 'Invalid activation request' })
  @ApiResponse({
    status: 403,
    description: 'Financial settings permission and recent OTP required',
  })
  @ApiResponse({ status: 409, description: 'Active version or recovery draft changed' })
  async activateDualApprovalThresholdRecovery(
    @Body() raw: unknown,
    @Req() req: AuthenticatedRequest
  ) {
    this.assertFinancialThresholdPermission(req);
    const parsed = activateRecoveryDraft.safeParse(raw);
    if (!parsed.success) throw new BadRequestException('Invalid recovery activation request');
    return this.adminService.activateDualApprovalThresholdRecovery(
      parsed.data,
      req.session,
      req.ip ?? 'unknown'
    );
  }

  /**
   * PUT /api/admin/config/dual-approval-threshold
   *
   * Persists a new dual-approval threshold. Body: `{ threshold_irr }`.
   * Validated server-side: integer IRR between 0 and `Number.MAX_SAFE_INTEGER`
   * (0 = dual approval disabled). Changes are versioned and audited.
   * Permission: `admin:financial:edit` (T-09.07.01).
   *
   * Requires recent one-time-code verification.
   */
  @Put('config/dual-approval-threshold')
  @UseGuards(StepUpGuard)
  @RequiresStepUp()
  @ApiOperation({ summary: 'Update the dual-approval threshold configuration (admin)' })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['threshold_irr'],
      additionalProperties: false,
      properties: {
        threshold_irr: {
          type: 'integer',
          example: 500000000,
          minimum: 0,
          maximum: Number.MAX_SAFE_INTEGER,
        },
      },
    },
  })
  @ApiResponse({
    status: 200,
    description: 'Dual-approval threshold updated.',
    schema: {
      type: 'object',
      properties: {
        thresholdIrR: { type: 'number' },
      },
    },
  })
  @ApiResponse({ status: 400, description: 'Validation error' })
  @ApiResponse({ status: 403, description: 'Admin role required' })
  async setDualApprovalThreshold(@Body() rawBody: unknown, @Req() req: AuthenticatedRequest) {
    this.assertFinancialThresholdPermission(req);
    const ip = req.ip ?? req.socket?.remoteAddress ?? 'unknown';
    return this.adminService.setDualApprovalThresholdConfig(rawBody, req.session, ip);
  }

  /**
   * GET /api/admin/config/wallet-top-up-limit
   *
   * Returns the current admin-configurable per-transaction online wallet
   * top-up limit as `{ limitIrR, version }`. Falls back to
   * `{ limitIrR: 2_000_000_000, version: 0 }` (2,000,000,000 IRR) when no
   * value is persisted.
   * Permission: `admin:financial:edit` (T-09.10.01 / T-04.2.02.06).
   */
  @Get('config/wallet-top-up-limit')
  @ApiOperation({ summary: 'Get the online wallet top-up limit configuration (admin)' })
  @ApiResponse({
    status: 200,
    description: 'Current online wallet top-up limit config.',
    schema: {
      type: 'object',
      properties: {
        limitIrR: { type: 'number', example: 2000000000 },
        version: { type: 'number', example: 0 },
      },
    },
  })
  @ApiResponse({ status: 403, description: 'Admin role required' })
  async getWalletTopUpLimit(@Req() req: AuthenticatedRequest) {
    this.assertFinancialThresholdPermission(req);
    return this.adminService.getWalletTopUpLimitConfig();
  }

  @Get('config/wallet-top-up-limit/rollback-history')
  @ApiOperation({ summary: 'Read wallet top-up limit revisions and the current recovery draft' })
  @ApiQuery({ name: 'beforeVersion', required: false, type: Number })
  @ApiResponse({ status: 200, description: 'Recovery history and current draft' })
  @ApiResponse({ status: 400, description: 'Invalid history cursor' })
  @ApiResponse({ status: 403, description: 'Financial settings permission required' })
  async walletLimitRecoveryHistory(@Query() raw: unknown, @Req() req: AuthenticatedRequest) {
    this.assertFinancialThresholdPermission(req);
    const parsed = activationHistoryQuery.safeParse(raw);
    if (!parsed.success) throw new BadRequestException('Invalid recovery history query');
    return this.adminService.getWalletLimitRecovery(req.session, parsed.data.beforeVersion);
  }

  @Post('config/wallet-top-up-limit/rollback-draft')
  @UseGuards(StepUpGuard)
  @RequiresStepUp()
  @ApiOperation({ summary: 'Prepare a wallet top-up limit recovery draft' })
  @ApiZodBody(stageRecoveryDraft)
  @ApiResponse({ status: 201, description: 'Reviewed revision placed in the recovery draft' })
  @ApiResponse({ status: 400, description: 'Invalid draft request' })
  @ApiResponse({
    status: 403,
    description: 'Financial settings permission and recent verification required',
  })
  @ApiResponse({ status: 404, description: 'Eligible source revision not found' })
  @ApiResponse({ status: 409, description: 'Active version changed' })
  async stageWalletLimitRecovery(@Body() raw: unknown, @Req() req: AuthenticatedRequest) {
    this.assertFinancialThresholdPermission(req);
    const parsed = stageRecoveryDraft.safeParse(raw);
    if (!parsed.success) throw new BadRequestException('Invalid recovery draft request');
    return this.adminService.stageWalletLimitRecovery(
      parsed.data,
      req.session,
      req.ip ?? 'unknown'
    );
  }

  @Post('config/wallet-top-up-limit/rollback-activate')
  @UseGuards(StepUpGuard)
  @RequiresStepUp()
  @HttpCode(200)
  @ApiOperation({ summary: 'Activate the reviewed wallet top-up limit as a new revision' })
  @ApiZodBody(activateRecoveryDraft)
  @ApiResponse({ status: 200, description: 'Activated revision and recovery draft receipt' })
  @ApiResponse({ status: 400, description: 'Invalid activation request' })
  @ApiResponse({
    status: 403,
    description: 'Financial settings permission and recent verification required',
  })
  @ApiResponse({ status: 409, description: 'Active version or recovery draft changed' })
  async activateWalletLimitRecovery(@Body() raw: unknown, @Req() req: AuthenticatedRequest) {
    this.assertFinancialThresholdPermission(req);
    const parsed = activateRecoveryDraft.safeParse(raw);
    if (!parsed.success) throw new BadRequestException('Invalid recovery activation request');
    return this.adminService.activateWalletLimitRecovery(
      parsed.data,
      req.session,
      req.ip ?? 'unknown'
    );
  }

  /**
   * PUT /api/admin/config/wallet-top-up-limit
   *
   * Persists a new per-transaction online wallet top-up limit. Body:
   * `{ limit_irr, expected_version? }`. Validated server-side: integer IRR between 0 and
   * `Number.MAX_SAFE_INTEGER` (0 = all online top-ups blocked). Changes are
   * versioned and audited (config_change). Optional `expected_version` is
   * compared against the locked `app_config.version` (or `0` when absent)
   * so a stale admin editor cannot clobber a later write (T-04.2.02.06).
   * Permission: `admin:financial:edit` (T-09.10.01).
   *
   * Requires recent password confirmation.
   */
  @Put('config/wallet-top-up-limit')
  @UseGuards(StepUpGuard)
  @RequiresStepUp()
  @ApiOperation({ summary: 'Update the online wallet top-up limit configuration (admin)' })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['limit_irr'],
      additionalProperties: false,
      properties: {
        limit_irr: {
          type: 'integer',
          example: 2000000000,
          minimum: 0,
          maximum: Number.MAX_SAFE_INTEGER,
        },
        expected_version: {
          type: 'integer',
          example: 0,
          minimum: 0,
          maximum: Number.MAX_SAFE_INTEGER,
        },
      },
    },
  })
  @ApiResponse({
    status: 200,
    description: 'Online wallet top-up limit updated.',
    schema: {
      type: 'object',
      properties: {
        limitIrR: { type: 'number' },
        version: { type: 'number' },
      },
    },
  })
  @ApiResponse({ status: 400, description: 'Validation error' })
  @ApiResponse({ status: 403, description: 'Admin role required' })
  @ApiResponse({ status: 409, description: 'Stale expected_version' })
  async setWalletTopUpLimit(@Body() rawBody: unknown, @Req() req: AuthenticatedRequest) {
    this.assertFinancialThresholdPermission(req);
    const ip = req.ip ?? req.socket?.remoteAddress ?? 'unknown';
    assertWalletLimitFields(rawBody);
    return this.adminService.setWalletTopUpLimitConfig(rawBody, req.session, ip);
  }

  /**
   * Permission gate for electricity-ordering settings (S-09.10).
   *
   * The S-09.10 mandatory green-electricity rules surface (T-09.10.02) is
   * protected by the `admin:catalogue:edit` capability. Capabilities are read from current database roles.  Centralized here as a single enforcement point
   * for the whole S-09.10 config surface.
   */
  private assertElectricitySettingsPermission(req: AuthenticatedRequest): void {
    if (!hasStaffPermission(req, 'admin:catalogue:edit')) {
      throw new HttpException(
        {
          statusCode: 403,
          error: ErrorCodes.AUTHZ_FORBIDDEN.code,
          message: 'Admin role required to manage electricity ordering settings',
        },
        403
      );
    }
  }

  @Get('config/wizard-draft-ttl')
  @ApiOperation({ summary: 'Get customer wizard draft retention in days' })
  @ApiResponse({ status: 200, description: 'Draft retention period (default 7 days).' })
  getWizardDraftTtl(@Req() req: AuthenticatedRequest) {
    return this.getElectricityOrderDraftTtl(req);
  }

  @Put('config/wizard-draft-ttl')
  @ApiOperation({ summary: 'Set retention for onboarding, electricity, saving and solar drafts' })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['days'],
      additionalProperties: false,
      properties: { days: { type: 'integer', minimum: 1, maximum: 365 } },
    },
  })
  @ApiResponse({ status: 200, description: 'Updated draft retention period.' })
  setWizardDraftTtl(@Body() body: unknown, @Req() req: AuthenticatedRequest) {
    return this.setElectricityOrderDraftTtl(body, req);
  }

  @Get('config/electricity-order-draft-ttl')
  @ApiOperation({ summary: 'Get customer wizard draft retention (legacy electricity alias)' })
  @ApiResponse({ status: 200, description: 'Draft retention period (default 7 days).' })
  async getElectricityOrderDraftTtl(@Req() req: AuthenticatedRequest) {
    this.assertElectricitySettingsPermission(req);
    return this.adminService.getElectricityOrderDraftTtl();
  }

  @Put('config/electricity-order-draft-ttl')
  @ApiOperation({ summary: 'Set customer wizard draft retention (legacy electricity alias)' })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['days'],
      additionalProperties: false,
      properties: { days: { type: 'integer', minimum: 1, maximum: 365 } },
    },
  })
  @ApiResponse({ status: 200, description: 'Updated draft retention period.' })
  async setElectricityOrderDraftTtl(@Body() body: unknown, @Req() req: AuthenticatedRequest) {
    this.assertElectricitySettingsPermission(req);
    if (
      !body ||
      typeof body !== 'object' ||
      Array.isArray(body) ||
      Object.keys(body).length !== 1 ||
      !('days' in body) ||
      typeof body.days !== 'number' ||
      !Number.isInteger(body.days) ||
      body.days < 1 ||
      body.days > 365
    ) {
      if (
        body &&
        typeof body === 'object' &&
        !Array.isArray(body) &&
        Object.keys(body).every((key) => key === 'days')
      )
        throw new InputFieldException(['days']);
      throw new HttpException({ error: ErrorCodes.VALIDATION_INPUT_INVALID.code }, 400);
    }
    return this.adminService.setElectricityOrderDraftTtl(
      body.days,
      req.session,
      req.ip ?? 'unknown'
    );
  }

  @Get('config/electricity-contract-template')
  @ApiOperation({
    summary: 'Get the selected preliminary electricity contract template and available versions',
  })
  async getElectricityContractTemplate(@Req() req: AuthenticatedRequest) {
    this.assertElectricitySettingsPermission(req);
    return this.adminService.getElectricityContractTemplate();
  }

  @Put('config/electricity-contract-template')
  @ApiOperation({
    summary: 'Select a versioned template for new preliminary electricity contracts',
  })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['versionId'],
      additionalProperties: false,
      properties: { versionId: { type: 'string', format: 'uuid', nullable: true } },
    },
  })
  async setElectricityContractTemplate(@Body() body: unknown, @Req() req: AuthenticatedRequest) {
    this.assertElectricitySettingsPermission(req);
    const parsed = z.object({ versionId: z.string().uuid().nullable() }).strict().safeParse(body);
    if (!parsed.success) {
      if (
        parsed.error.issues.every(
          (issue) => issue.path.length === 1 && issue.path[0] === 'versionId'
        )
      )
        throw new InputFieldException(['versionId']);
      throw new HttpException({ error: ErrorCodes.VALIDATION_INPUT_INVALID.code }, 400);
    }
    return this.adminService.setElectricityContractTemplate(
      parsed.data.versionId,
      req.session,
      req.ip ?? 'unknown'
    );
  }

  @Get('config/wizard-draft-ttl/rollback-history')
  @ApiOperation({ summary: 'Read previous wizard draft retention revisions' })
  @ApiQuery({ name: 'beforeVersion', required: false, type: Number })
  wizardDraftTtlHistory(@Req() req: AuthenticatedRequest, @Query() query: unknown) {
    return this.electricitySettingHistory('wizard-draft-ttl', req, query);
  }

  @Get('config/electricity-contract-template/rollback-history')
  @ApiOperation({ summary: 'Read previous preliminary electricity template selections' })
  @ApiQuery({ name: 'beforeVersion', required: false, type: Number })
  electricityTemplateHistory(@Req() req: AuthenticatedRequest, @Query() query: unknown) {
    return this.electricitySettingHistory('electricity-contract-template', req, query);
  }

  @Post('config/wizard-draft-ttl/rollback-draft')
  @UseGuards(StepUpGuard)
  @RequiresStepUp()
  @ApiOperation({ summary: 'Prepare a wizard draft retention recovery draft' })
  @ApiZodBody(stageElectricitySetting)
  stageWizardDraftTtl(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.stageElectricitySetting('wizard-draft-ttl', req, body);
  }

  @Post('config/electricity-contract-template/rollback-draft')
  @UseGuards(StepUpGuard)
  @RequiresStepUp()
  @ApiOperation({ summary: 'Prepare a preliminary electricity template recovery draft' })
  @ApiZodBody(stageElectricitySetting)
  stageElectricityTemplate(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.stageElectricitySetting('electricity-contract-template', req, body);
  }

  @Post('config/wizard-draft-ttl/rollback-activate')
  @HttpCode(200)
  @UseGuards(StepUpGuard)
  @RequiresStepUp()
  @ApiOperation({ summary: 'Activate a reviewed wizard draft retention revision' })
  @ApiZodBody(activateElectricitySetting)
  activateWizardDraftTtl(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.activateElectricitySetting('wizard-draft-ttl', req, body);
  }

  @Post('config/electricity-contract-template/rollback-activate')
  @HttpCode(200)
  @UseGuards(StepUpGuard)
  @RequiresStepUp()
  @ApiOperation({ summary: 'Activate a reviewed preliminary electricity template selection' })
  @ApiZodBody(activateElectricitySetting)
  activateElectricityTemplate(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.activateElectricitySetting('electricity-contract-template', req, body);
  }

  private electricitySettingHistory(
    setting: ElectricitySettingRoute,
    req: AuthenticatedRequest,
    query: unknown
  ) {
    this.assertElectricitySettingsPermission(req);
    const parsed = activationHistoryQuery.safeParse(query);
    if (!parsed.success) throw new BadRequestException('Invalid recovery history query');
    return this.adminService.electricityRecoveryHistory(
      setting,
      req.session,
      parsed.data.beforeVersion
    );
  }

  private stageElectricitySetting(
    setting: ElectricitySettingRoute,
    req: AuthenticatedRequest,
    body: unknown
  ) {
    this.assertElectricitySettingsPermission(req);
    const parsed = stageElectricitySetting.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Invalid recovery draft request');
    return this.adminService.stageElectricityRecovery(
      setting,
      parsed.data,
      req.session,
      req.ip ?? 'unknown'
    );
  }

  private activateElectricitySetting(
    setting: ElectricitySettingRoute,
    req: AuthenticatedRequest,
    body: unknown
  ) {
    this.assertElectricitySettingsPermission(req);
    const parsed = activateElectricitySetting.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Invalid recovery activation request');
    return this.adminService.activateElectricityRecovery(
      setting,
      parsed.data,
      req.session,
      req.ip ?? 'unknown'
    );
  }

  /**
   * GET /api/admin/config/green-electricity-rules
   *
   * Returns the current admin-configurable mandatory green-electricity
   * rules as `{ simpleOrder, advancedOrder }` (snake_case). Falls back to
   * the T-09.10.02 defaults (simple enabled, advanced disabled, 1000 kW
   * threshold, 4% share) when no value is persisted.
   * Permission: `admin:catalogue:edit` (T-09.10.02).
   */
  @Get('config/green-electricity-rules')
  @ApiOperation({ summary: 'Get the mandatory green-electricity rules configuration (admin)' })
  @ApiResponse({
    status: 200,
    description: 'Current green-electricity rules configuration (both order modes).',
    schema: {
      type: 'object',
      properties: {
        simpleOrder: {
          type: 'object',
          properties: {
            mandatoryGreenEnabled: { type: 'boolean' },
            averagePowerThresholdKw: { type: 'number' },
            mandatoryGreenSharePercent: { type: 'number' },
          },
        },
        advancedOrder: {
          type: 'object',
          properties: {
            mandatoryGreenEnabled: { type: 'boolean' },
            averagePowerThresholdKw: { type: 'number' },
            mandatoryGreenSharePercent: { type: 'number' },
          },
        },
      },
    },
  })
  @ApiResponse({ status: 403, description: 'Admin role required' })
  async getGreenElectricityRules(@Req() req: AuthenticatedRequest) {
    this.assertElectricitySettingsPermission(req);
    return this.adminService.getGreenElectricityConfig();
  }

  @Get('config/green-electricity-rules/rollback-history')
  @ApiOperation({ summary: 'Read published green rule revisions and the current recovery draft' })
  @ApiQuery({ name: 'beforeVersion', required: false, type: Number })
  async greenRuleRecoveryHistory(@Query() raw: unknown, @Req() req: AuthenticatedRequest) {
    this.assertElectricitySettingsPermission(req);
    const parsed = greenRecoveryHistoryQuery.safeParse(raw);
    if (!parsed.success) throw new BadRequestException('Invalid recovery history query');
    return this.adminService.getGreenRuleRecovery(req.session, parsed.data.beforeVersion);
  }

  @Post('config/green-electricity-rules/rollback-draft')
  @UseGuards(StepUpGuard)
  @RequiresStepUp()
  @ApiOperation({ summary: 'Prepare a green rule recovery draft from a prior published revision' })
  @ApiZodBody(greenRecoveryStageBody)
  async stageGreenRuleRecovery(@Body() raw: unknown, @Req() req: AuthenticatedRequest) {
    this.assertElectricitySettingsPermission(req);
    const parsed = greenRecoveryStageBody.safeParse(raw);
    if (!parsed.success) throw new BadRequestException('Invalid recovery draft request');
    return this.adminService.stageGreenRuleRecovery(parsed.data, req.session, req.ip ?? 'unknown');
  }

  @Post('config/green-electricity-rules/rollback-activate')
  @UseGuards(StepUpGuard)
  @RequiresStepUp()
  @HttpCode(200)
  @ApiOperation({ summary: 'Activate the exact green rule recovery draft as a new revision' })
  @ApiZodBody(greenRecoveryActivateBody)
  async activateGreenRuleRecovery(@Body() raw: unknown, @Req() req: AuthenticatedRequest) {
    this.assertElectricitySettingsPermission(req);
    const parsed = greenRecoveryActivateBody.safeParse(raw);
    if (!parsed.success) throw new BadRequestException('Invalid recovery activation request');
    return this.adminService.activateGreenRuleRecovery(
      parsed.data,
      req.session,
      req.ip ?? 'unknown'
    );
  }

  /**
   * GET /api/admin/config/green-electricity-rules/safety-status
   *
   * T-09.10.03 — Green rule activation safety status. Reports, for each
   * order mode, whether the mandatory-green rule is active and whether it is
   * currently blocked (fail-closed) because the green electricity product is
   * not activatable (missing/inactive/unpriced). The admin UI uses this to
   * alert when an active rule has become unenforceable. Permission:
   * `admin:catalogue:edit`.
   */
  @Get('config/green-electricity-rules/safety-status')
  @ApiOperation({ summary: 'Get the mandatory green-electricity rule safety status (admin)' })
  @ApiResponse({
    status: 200,
    description: 'Per-mode rule activation + fail-closed safety status.',
    schema: {
      type: 'object',
      properties: {
        product: {
          type: 'object',
          properties: {
            exists: { type: 'boolean' },
            status: { type: 'string', nullable: true },
            priceIrR: { type: 'number', nullable: true },
          },
        },
        simpleOrder: {
          type: 'object',
          properties: {
            ruleActive: { type: 'boolean' },
            blocked: { type: 'boolean' },
            reasons: { type: 'array', items: { type: 'string' } },
          },
        },
        advancedOrder: {
          type: 'object',
          properties: {
            ruleActive: { type: 'boolean' },
            blocked: { type: 'boolean' },
            reasons: { type: 'array', items: { type: 'string' } },
          },
        },
      },
    },
  })
  @ApiResponse({ status: 403, description: 'Admin role required' })
  async getGreenElectricitySafetyStatus(@Req() req: AuthenticatedRequest) {
    this.assertElectricitySettingsPermission(req);
    return this.adminService.getGreenElectricitySafetyStatus();
  }

  /**
   * PUT /api/admin/config/green-electricity-rules
   *
   * Persists new mandatory green-electricity rules for both order modes.
   * Body: `{ simple_order, advanced_order }`, each a mode object with
   * `mandatory_green_enabled` (boolean), `average_power_threshold_kw`
   * (integer >= 0), and `mandatory_green_share_percent` (0..100). Validated
   * server-side; changes are versioned and audited (config_change). Changes
   * affect new orders only. The product-state fail-closed safety check is
   * T-09.10.03.
   * Permission: `admin:catalogue:edit` (T-09.10.02).
   *
   * Password step-up is required before changing ordering rules.
   */
  @Put('config/green-electricity-rules')
  @UseGuards(StepUpGuard)
  @RequiresStepUp()
  @ApiOperation({ summary: 'Update the mandatory green-electricity rules configuration (admin)' })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['simple_order', 'advanced_order'],
      additionalProperties: false,
      properties: {
        simple_order: {
          type: 'object',
          additionalProperties: false,
          required: [
            'mandatory_green_enabled',
            'average_power_threshold_kw',
            'mandatory_green_share_percent',
          ],
          properties: {
            mandatory_green_enabled: { type: 'boolean', example: true },
            average_power_threshold_kw: {
              type: 'integer',
              example: 1000,
              minimum: 0,
              maximum: Number.MAX_SAFE_INTEGER,
            },
            mandatory_green_share_percent: { type: 'number', example: 4, minimum: 0, maximum: 100 },
          },
        },
        advanced_order: {
          type: 'object',
          additionalProperties: false,
          required: [
            'mandatory_green_enabled',
            'average_power_threshold_kw',
            'mandatory_green_share_percent',
          ],
          properties: {
            mandatory_green_enabled: { type: 'boolean', example: false },
            average_power_threshold_kw: {
              type: 'integer',
              example: 1000,
              minimum: 0,
              maximum: Number.MAX_SAFE_INTEGER,
            },
            mandatory_green_share_percent: { type: 'number', example: 4, minimum: 0, maximum: 100 },
          },
        },
      },
    },
  })
  @ApiResponse({
    status: 200,
    description: 'Mandatory green-electricity rules updated.',
    schema: {
      type: 'object',
      properties: {
        simple_order: {
          type: 'object',
          properties: {
            mandatory_green_enabled: { type: 'boolean' },
            average_power_threshold_kw: { type: 'integer' },
            mandatory_green_share_percent: { type: 'number' },
          },
        },
        advanced_order: {
          type: 'object',
          properties: {
            mandatory_green_enabled: { type: 'boolean' },
            average_power_threshold_kw: { type: 'integer' },
            mandatory_green_share_percent: { type: 'number' },
          },
        },
      },
    },
  })
  @ApiResponse({ status: 400, description: 'Validation error' })
  @ApiResponse({ status: 403, description: 'Admin role required' })
  async setGreenElectricityRules(@Body() rawBody: unknown, @Req() req: AuthenticatedRequest) {
    this.assertElectricitySettingsPermission(req);
    assertGreenSettingsFields(rawBody);
    const ip = req.ip ?? req.socket?.remoteAddress ?? 'unknown';
    return this.adminService.setGreenElectricityConfig(rawBody, req.session, ip);
  }

  /**
   * Permission gate for service response target configuration (S-09.08).
   *
   * The S-09.08 service-targets surface (T-09.08.01) is protected by the
   * `admin:service-targets:edit` capability. Capabilities are read from current database roles.  Centralized
   * here as a single enforcement point for the whole S-09.08 config surface.
   */
  private assertServiceTargetsEditPermission(req: AuthenticatedRequest): void {
    if (!hasStaffPermission(req, 'admin:service-targets:edit')) {
      throw new HttpException(
        {
          statusCode: 403,
          error: ErrorCodes.AUTHZ_FORBIDDEN.code,
          message: 'Admin role required to manage service response targets',
        },
        403
      );
    }
  }

  /**
   * GET /api/admin/config/service-response-targets
   *
   * Returns the admin-configured response targets per service type (hours),
   * defaulting every type to `null` (disabled) when nothing has been
   * persisted yet.
   */
  @Get('config/service-response-targets')
  @ApiOperation({ summary: 'Get the service response targets configuration (admin)' })
  @ApiResponse({
    status: 200,
    description: 'Current service response targets (hours per service type).',
    schema: {
      type: 'object',
      properties: {
        ticket: { type: 'number', nullable: true },
        verification_case: { type: 'number', nullable: true },
        consultation: { type: 'number', nullable: true },
      },
    },
  })
  @ApiResponse({ status: 401, description: 'Not authenticated' })
  @ApiResponse({ status: 403, description: 'Admin role required' })
  async getServiceResponseTargets(@Req() req: AuthenticatedRequest) {
    this.assertServiceTargetsEditPermission(req);
    return this.adminService.getServiceResponseTargets();
  }

  /**
   * PUT /api/admin/config/service-response-targets
   *
   * Persists a new service response target map. Body is a flat map of
   * service type → target hours (`null` disables a type); the map is a
   * full replace — types omitted from the payload become disabled.
   *
   * Note: breached targets create staff alerts but do not promise a service
   * level to customers.
   */
  @Put('config/service-response-targets')
  @UseGuards(StepUpGuard)
  @RequiresStepUp()
  @ApiOperation({ summary: 'Update the service response targets configuration (admin)' })
  @ApiBody({
    schema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        ticket: {
          type: 'integer',
          nullable: true,
          example: 48,
          minimum: 1,
          maximum: MAX_SERVICE_RESPONSE_TARGET_HOURS,
        },
        verification_case: {
          type: 'integer',
          nullable: true,
          example: 72,
          minimum: 1,
          maximum: MAX_SERVICE_RESPONSE_TARGET_HOURS,
        },
        consultation: {
          type: 'integer',
          nullable: true,
          example: 24,
          minimum: 1,
          maximum: MAX_SERVICE_RESPONSE_TARGET_HOURS,
        },
      },
    },
  })
  @ApiResponse({
    status: 200,
    description: 'Service response targets updated.',
    schema: {
      type: 'object',
      properties: {
        ticket: { type: 'number', nullable: true },
        verification_case: { type: 'number', nullable: true },
        consultation: { type: 'number', nullable: true },
      },
    },
  })
  @ApiResponse({ status: 400, description: 'Validation error' })
  @ApiResponse({ status: 403, description: 'Admin role required' })
  async setServiceResponseTargets(@Body() rawBody: unknown, @Req() req: AuthenticatedRequest) {
    this.assertServiceTargetsEditPermission(req);
    assertServiceSettingsFields(rawBody, 'targets');
    const ip = req.ip ?? req.socket?.remoteAddress ?? 'unknown';
    return this.adminService.setServiceResponseTargets(rawBody, req.session, ip);
  }

  /**
   * Permission gate for service escalation policy configuration (S-09.08,
   * T-09.08.03).
   *
   * The S-09.08 escalation-policy surface is protected by the
   * `admin:service-escalation:edit` capability. Capabilities are read from current database roles.
   * Centralized here as a single enforcement point for the escalation config
   * surface.
   */
  private assertEscalationEditPermission(req: AuthenticatedRequest): void {
    if (!hasStaffPermission(req, 'admin:service-escalation:edit')) {
      throw new HttpException(
        {
          statusCode: 403,
          error: ErrorCodes.AUTHZ_FORBIDDEN.code,
          message: 'Admin role required to manage the service escalation policy',
        },
        403
      );
    }
  }

  /**
   * GET /api/admin/config/escalation-policy
   *
   * Returns the admin-configured service escalation policy per service type,
   * defaulting every type to `null` (escalation disabled) when nothing has
   * been persisted yet.
   */
  @Get('config/escalation-policy')
  @ApiOperation({ summary: 'Get the service escalation policy configuration (admin)' })
  @ApiResponse({
    status: 200,
    description: 'Current escalation policy per service type.',
    schema: {
      type: 'object',
      properties: {
        ticket: {
          type: 'object',
          nullable: true,
          properties: {
            level2: {
              type: 'object',
              properties: {
                delayHours: { type: 'number', nullable: true },
                channels: { type: 'array', items: { type: 'string' } },
              },
            },
            level3: {
              type: 'object',
              properties: {
                delayHours: { type: 'number', nullable: true },
                channels: { type: 'array', items: { type: 'string' } },
              },
            },
          },
        },
        verification_case: { type: 'object', nullable: true },
        consultation: { type: 'object', nullable: true },
      },
    },
  })
  @ApiResponse({ status: 401, description: 'Not authenticated' })
  @ApiResponse({ status: 403, description: 'Admin role required' })
  async getEscalationPolicy(@Req() req: AuthenticatedRequest) {
    this.assertEscalationEditPermission(req);
    return this.adminService.getEscalationPolicy();
  }

  /**
   * PUT /api/admin/config/escalation-policy
   *
   * Persists a new service escalation policy. Body is a map of service type →
   * `{ level2: { delayHours, channels }, level3: { delayHours, channels } }`
   * or `null` to disable escalation for a type. The map is a full replace —
   * types omitted from the payload become disabled.
   */
  @Put('config/escalation-policy')
  @UseGuards(StepUpGuard)
  @RequiresStepUp()
  @ApiOperation({ summary: 'Update the service escalation policy configuration (admin)' })
  @ApiBody({
    schema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        ticket: escalationPolicyRequest,
        verification_case: escalationPolicyRequest,
        consultation: escalationPolicyRequest,
      },
    },
  })
  @ApiResponse({
    status: 200,
    description: 'Escalation policy updated.',
    schema: {
      type: 'object',
      properties: {
        ticket: { type: 'object', nullable: true },
        verification_case: { type: 'object', nullable: true },
        consultation: { type: 'object', nullable: true },
      },
    },
  })
  @ApiResponse({ status: 400, description: 'Validation error' })
  @ApiResponse({ status: 403, description: 'Admin role required' })
  async setEscalationPolicy(@Body() rawBody: unknown, @Req() req: AuthenticatedRequest) {
    this.assertEscalationEditPermission(req);
    assertServiceSettingsFields(rawBody, 'escalation');
    const ip = req.ip ?? req.socket?.remoteAddress ?? 'unknown';
    return this.adminService.setEscalationPolicy(rawBody, req.session, ip);
  }

  @Get('config/service-response-targets/rollback-history')
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({ summary: 'Read previous service response targets revisions' })
  @ApiQuery({ name: 'beforeVersion', required: false, type: Number })
  readServiceTargetsRecovery(@Req() req: AuthenticatedRequest, @Query() query: unknown) {
    return this.readServiceRecovery('targets', req, query);
  }

  @Post('config/service-response-targets/rollback-draft')
  @UseGuards(StepUpGuard)
  @RequiresStepUp()
  @ApiOperation({ summary: 'Prepare a service response targets recovery draft' })
  @ApiZodBody(stageRecoveryDraft)
  stageServiceTargetsRecovery(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.stageServiceRecovery('targets', req, body);
  }

  @Post('config/service-response-targets/rollback-activate')
  @HttpCode(200)
  @UseGuards(StepUpGuard)
  @RequiresStepUp()
  @ApiOperation({ summary: 'Activate a service response targets recovery draft' })
  @ApiZodBody(activateRecoveryDraft)
  activateServiceTargetsRecovery(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.activateServiceRecovery('targets', req, body);
  }

  @Get('config/escalation-policy/rollback-history')
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({ summary: 'Read previous service escalation policy revisions' })
  @ApiQuery({ name: 'beforeVersion', required: false, type: Number })
  readEscalationPolicyRecovery(@Req() req: AuthenticatedRequest, @Query() query: unknown) {
    return this.readServiceRecovery('escalation', req, query);
  }

  @Post('config/escalation-policy/rollback-draft')
  @UseGuards(StepUpGuard)
  @RequiresStepUp()
  @ApiOperation({ summary: 'Prepare a service escalation policy recovery draft' })
  @ApiZodBody(stageRecoveryDraft)
  stageEscalationPolicyRecovery(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.stageServiceRecovery('escalation', req, body);
  }

  @Post('config/escalation-policy/rollback-activate')
  @HttpCode(200)
  @UseGuards(StepUpGuard)
  @RequiresStepUp()
  @ApiOperation({ summary: 'Activate a service escalation policy recovery draft' })
  @ApiZodBody(activateRecoveryDraft)
  activateEscalationPolicyRecovery(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.activateServiceRecovery('escalation', req, body);
  }

  private assertServiceRecoveryPermission(setting: ServiceSetting, req: AuthenticatedRequest) {
    if (setting === 'targets') this.assertServiceTargetsEditPermission(req);
    else this.assertEscalationEditPermission(req);
  }

  private readServiceRecovery(setting: ServiceSetting, req: AuthenticatedRequest, query: unknown) {
    this.assertServiceRecoveryPermission(setting, req);
    const parsed = activationHistoryQuery.safeParse(query);
    if (!parsed.success)
      throw new HttpException({ error: ErrorCodes.VALIDATION_INPUT_INVALID.code }, 400);
    return this.adminService.serviceRecoveryHistory(
      setting,
      req.session,
      parsed.data.beforeVersion
    );
  }

  private stageServiceRecovery(setting: ServiceSetting, req: AuthenticatedRequest, body: unknown) {
    this.assertServiceRecoveryPermission(setting, req);
    const parsed = stageRecoveryDraft.safeParse(body);
    if (!parsed.success)
      throw new HttpException({ error: ErrorCodes.VALIDATION_INPUT_INVALID.code }, 400);
    return this.adminService.stageServiceRecovery(
      setting,
      parsed.data,
      req.session,
      req.ip ?? 'unknown'
    );
  }

  private activateServiceRecovery(
    setting: ServiceSetting,
    req: AuthenticatedRequest,
    body: unknown
  ) {
    this.assertServiceRecoveryPermission(setting, req);
    const parsed = activateRecoveryDraft.safeParse(body);
    if (!parsed.success)
      throw new HttpException({ error: ErrorCodes.VALIDATION_INPUT_INVALID.code }, 400);
    return this.adminService.activateServiceRecovery(
      setting,
      parsed.data,
      req.session,
      req.ip ?? 'unknown'
    );
  }

  /**
   * Permission gate for staff teams and assignment rules (S-09.08,
   * T-09.08.02).
   *
   * The S-09.08 staff-teams surface is protected by the
   * `admin:staff-teams:edit` capability. Capabilities are read from current database roles.  Centralized here as a single enforcement point for the whole
   * staff-teams surface.
   */
  private assertStaffTeamsEditPermission(req: AuthenticatedRequest): void {
    if (!hasStaffPermission(req, 'admin:staff-teams:edit')) {
      throw new HttpException(
        {
          statusCode: 403,
          error: ErrorCodes.AUTHZ_FORBIDDEN.code,
          message: 'Admin role required to manage staff teams',
        },
        403
      );
    }
  }

  /**
   * GET /api/admin/staff-teams
   *
   * Lists all staff teams (S-09.08, T-09.08.02), each with its member user
   * ids, ordered by name.
   */
  @Get('staff-teams/members')
  async staffTeamCandidates(
    @Req() req: AuthenticatedRequest,
    @Query('q') q?: string,
    @Query('teamId') teamId?: string
  ) {
    this.assertStaffTeamsEditPermission(req);
    if (
      (q !== undefined && typeof q !== 'string') ||
      (teamId !== undefined && typeof teamId !== 'string')
    )
      throw new BadRequestException('Invalid staff search');
    return withStaffReadAuthority(req.session, 'admin:staff-teams:edit', (client) =>
      this.adminService.staffTeamCandidates(q ?? '', teamId, client)
    );
  }

  @Get('staff-teams')
  @ApiOperation({ summary: 'List staff teams (admin)' })
  @ApiResponse({
    status: 200,
    description: 'Staff teams with members.',
    schema: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          name: { type: 'string' },
          description: { type: 'string', nullable: true },
          skillTags: { type: 'array', items: { type: 'string' } },
          isActive: { type: 'boolean' },
          memberUserIds: { type: 'array', items: { type: 'string' } },
          leadUserId: {
            type: 'string',
            nullable: true,
            description: 'Selected team member who receives escalation alerts',
          },
          createdAt: { type: 'string' },
          updatedAt: { type: 'string' },
        },
      },
    },
  })
  @ApiResponse({ status: 401, description: 'Not authenticated' })
  @ApiResponse({ status: 403, description: 'Admin role required' })
  async listStaffTeams(@Req() req: AuthenticatedRequest) {
    this.assertStaffTeamsEditPermission(req);
    return this.adminService.listStaffTeams();
  }

  @Get('staff-teams/:id')
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({ summary: 'Get one staff team' })
  @ApiParam({ name: 'id', description: 'Staff team UUID' })
  @ApiResponse({ status: 200, description: 'Staff team with members', schema: { type: 'object' } })
  @ApiResponse({ status: 403, description: 'Staff team access is required' })
  @ApiResponse({ status: 404, description: 'Staff team not found' })
  getStaffTeam(@Param('id', new ParseUUIDPipe()) id: string, @Req() req: AuthenticatedRequest) {
    this.assertStaffTeamsEditPermission(req);
    return this.adminService.getStaffTeam(id, req.session);
  }

  /**
   * POST /api/admin/staff-teams
   *
   * Creates a staff team with its members. Body:
   * `{ name, description?, skillTags?, memberUserIds? }`. Member user ids
   * must reference existing users.
   */
  @Post('staff-teams')
  @UseGuards(StepUpGuard)
  @RequiresStepUp()
  @ApiOperation({ summary: 'Create a staff team (admin)' })
  @ApiBody({
    schema: {
      type: 'object',
      additionalProperties: false,
      required: ['name'],
      properties: {
        name: { type: 'string', minLength: 1, maxLength: 80, example: 'Billing Support' },
        description: { type: 'string', nullable: true, maxLength: STAFF_TEAM_DESCRIPTION_MAX },
        ...teamLists,
        leadUserId: {
          type: 'string',
          minLength: 1,
          maxLength: STAFF_TEAM_USER_ID_MAX,
          nullable: true,
          description: 'Selected team member who receives escalation alerts',
        },
      },
    },
  })
  @ApiResponse({
    status: 201,
    description: 'Staff team created.',
    schema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        name: { type: 'string' },
        description: { type: 'string', nullable: true },
        skillTags: { type: 'array', items: { type: 'string' } },
        isActive: { type: 'boolean' },
        memberUserIds: { type: 'array', items: { type: 'string' } },
        leadUserId: {
          type: 'string',
          nullable: true,
          description: 'Selected team member who receives escalation alerts',
        },
        createdAt: { type: 'string' },
        updatedAt: { type: 'string' },
      },
    },
  })
  @ApiResponse({ status: 400, description: 'Validation error' })
  @ApiResponse({ status: 401, description: 'Not authenticated' })
  @ApiResponse({ status: 403, description: 'Admin role required' })
  @ApiResponse({ status: 409, description: 'Team name already taken' })
  @HttpCode(201)
  async createStaffTeam(@Body() rawBody: unknown, @Req() req: AuthenticatedRequest) {
    this.assertStaffTeamsEditPermission(req);
    assertStaffTeamFields(rawBody);
    const ip = req.ip ?? req.socket?.remoteAddress ?? 'unknown';
    return this.adminService.createStaffTeam(rawBody, req.session, ip);
  }

  /**
   * PUT /api/admin/staff-teams/:id
   *
   * Updates a staff team. Body is partial — omitted fields keep their
   * current values. Members are replaced in full when `memberUserIds` is
   * provided.
   */
  @Put('staff-teams/:id')
  @UseGuards(StepUpGuard)
  @RequiresStepUp()
  @ApiOperation({ summary: 'Update a staff team (admin)' })
  @ApiParam({ name: 'id', description: 'Staff team UUID', type: 'string' })
  @ApiBody({
    schema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        name: { type: 'string', minLength: 1, maxLength: 80 },
        description: { type: 'string', nullable: true, maxLength: STAFF_TEAM_DESCRIPTION_MAX },
        ...teamLists,
        leadUserId: {
          type: 'string',
          minLength: 1,
          maxLength: STAFF_TEAM_USER_ID_MAX,
          nullable: true,
          description: 'Selected team member who receives escalation alerts',
        },
      },
    },
  })
  @ApiResponse({
    status: 200,
    description: 'Staff team updated.',
    schema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        name: { type: 'string' },
        description: { type: 'string', nullable: true },
        skillTags: { type: 'array', items: { type: 'string' } },
        isActive: { type: 'boolean' },
        memberUserIds: { type: 'array', items: { type: 'string' } },
        leadUserId: {
          type: 'string',
          nullable: true,
          description: 'Selected team member who receives escalation alerts',
        },
        createdAt: { type: 'string' },
        updatedAt: { type: 'string' },
      },
    },
  })
  @ApiResponse({ status: 400, description: 'Validation error' })
  @ApiResponse({ status: 401, description: 'Not authenticated' })
  @ApiResponse({ status: 403, description: 'Admin role required' })
  @ApiResponse({ status: 404, description: 'Team not found' })
  @ApiResponse({ status: 409, description: 'Team name already taken' })
  async updateStaffTeam(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() rawBody: unknown,
    @Req() req: AuthenticatedRequest
  ) {
    this.assertStaffTeamsEditPermission(req);
    assertStaffTeamFields(rawBody, true);
    const ip = req.ip ?? req.socket?.remoteAddress ?? 'unknown';
    return this.adminService.updateStaffTeam(id, rawBody, req.session, ip);
  }

  /**
   * DELETE /api/admin/staff-teams/:id
   *
   * Deletes a staff team (memberships cascade). Assignment rules naming the
   * team are left intact — the assignment engine treats unknown teams as
   * manual assignment.
   */
  @Delete('staff-teams/:id')
  @UseGuards(StepUpGuard)
  @RequiresStepUp()
  @ApiOperation({ summary: 'Delete a staff team (admin)' })
  @ApiBody({ required: false, schema: { type: 'object', additionalProperties: false } })
  @ApiParam({ name: 'id', description: 'Staff team UUID', type: 'string' })
  @ApiResponse({
    status: 200,
    description: 'Team deleted.',
    schema: { type: 'object', properties: { deleted: { type: 'boolean' } } },
  })
  @ApiResponse({ status: 400, description: 'Invalid team ID or unexpected request body' })
  @ApiResponse({ status: 401, description: 'Not authenticated' })
  @ApiResponse({ status: 403, description: 'Admin role required' })
  @ApiResponse({ status: 404, description: 'Team not found' })
  async deleteStaffTeam(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: AuthenticatedRequest,
    @Body() body?: unknown
  ) {
    this.assertStaffTeamsEditPermission(req);
    assertEmptyCommandBody(body);
    const ip = req.ip ?? req.socket?.remoteAddress ?? 'unknown';
    return this.adminService.deleteStaffTeam(id, req.session, ip);
  }

  /**
   * GET /api/admin/config/assignment-rules
   *
   * Returns the admin-configured staff assignment rules per work type,
   * defaulting every type to manual assignment (`teamId: null`) when
   * nothing has been persisted yet.
   */
  @Get('config/assignment-rules')
  @ApiOperation({ summary: 'Get the staff assignment rules configuration (admin)' })
  @ApiResponse({
    status: 200,
    description: 'Current staff assignment rules per work type.',
    schema: assignmentRulesSchema,
  })
  @ApiResponse({ status: 401, description: 'Not authenticated' })
  @ApiResponse({ status: 403, description: 'Admin role required' })
  async getStaffAssignmentRules(@Req() req: AuthenticatedRequest) {
    this.assertStaffTeamsEditPermission(req);
    return this.adminService.getStaffAssignmentRules();
  }

  /**
   * PUT /api/admin/config/assignment-rules
   *
   * Persists new staff assignment rules. Body is a flat map of work type →
   * `{ teamId: string | null, strategy: 'round_robin' | 'expertise' | 'load' }`;
   * the map is a full replace — work types omitted from the payload fall
   * back to manual assignment (`teamId: null`).
   *
   * Note: rules take effect on new work; they do not retroactively
   * reassign existing items.
   */
  @Put('config/assignment-rules')
  @UseGuards(StepUpGuard)
  @RequiresStepUp()
  @ApiOperation({ summary: 'Update the staff assignment rules configuration (admin)' })
  @ApiBody({
    schema: assignmentRulesSchema,
  })
  @ApiResponse({
    status: 200,
    description: 'Staff assignment rules updated.',
    schema: assignmentRulesSchema,
  })
  @ApiResponse({ status: 400, description: 'Validation error' })
  @ApiResponse({ status: 401, description: 'Not authenticated' })
  @ApiResponse({ status: 403, description: 'Admin role required' })
  async setStaffAssignmentRules(@Body() rawBody: unknown, @Req() req: AuthenticatedRequest) {
    this.assertStaffTeamsEditPermission(req);
    assertStaffRoutingFields(rawBody);
    const ip = req.ip ?? req.socket?.remoteAddress ?? 'unknown';
    return this.adminService.setStaffAssignmentRules(rawBody, req.session, ip);
  }
}
