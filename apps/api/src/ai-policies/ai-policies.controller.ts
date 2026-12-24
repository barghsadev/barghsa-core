import { ApiZodBody } from '../openapi/zod-body.decorator.js';
import { rejectContentFields } from '../admin/content-input-fields.js';
import { hasStaffPermission } from '../session/staff-permissions.js';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpException,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { ErrorCodes } from '@barghsa/shared/errors';
import { ApiEmptyCommandBody, assertEmptyCommandBody } from '../common/empty-command-body.js';
import { SessionAuthGuard, type AuthenticatedRequest } from '../session/session.guard.js';
import { StepUpGuard, RequiresStepUp } from '../session/step-up.guard.js';
import {
  AiPoliciesService,
  POLICY_TYPES,
  type PolicyDto,
  type PolicyDetailDto,
  type PolicyGroupDto,
  type PolicyGroupDetailDto,
} from './ai-policies.service.js';
import { rulesSchemas } from './ai-policies.rules.js';

// ─── Validation schemas ────────────────────────────────────────────────────

const titleSchema = z.string().trim().min(1, 'Title is required').max(120);
const descriptionSchema = z.string().max(2000).default('');
const policyTypeSchema = z.enum(POLICY_TYPES);
const prioritySchema = z.number().int().min(-1000).max(1000);

// A rules-only edit uses the policy type stored under lock. Describe the
// permitted shapes here and leave that type check in the transaction.
const ruleInputs = z.union(Object.values(rulesSchemas));

export const CreatePolicySchema = z
  .object({
    title: titleSchema,
    description: descriptionSchema.optional(),
    policyType: policyTypeSchema,
    // Structured guardrail document; shape validated against the chosen
    // policyType below (rulesSchemas shared with the service).
    rules: z.record(z.string(), z.unknown()),
    // Optional initial active/inactive state; defaults to enabled.
    enabled: z.boolean().optional(),
    priority: prioritySchema.optional(),
  })
  .strict()
  .superRefine((v, ctx) => {
    const rulesSchema = rulesSchemas[v.policyType];
    const parsed = rulesSchema.safeParse(v.rules);
    if (!parsed.success) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['rules'],
        message: `Invalid rules for policy type "${v.policyType}": ${parsed.error.issues
          .map((i) => i.message)
          .join('; ')}`,
      });
    }
  });

export const UpdatePolicySchema = z
  .object({
    title: titleSchema.optional(),
    description: z.string().max(2000).optional(),
    policyType: policyTypeSchema.optional(),
    // Rules/type cross-validation happens authoritatively in the service
    // where the stored policy_type is known (a rules-only update must be
    // checked against the existing type; a type change requires new rules).
    // The both-fields-present case is also checked here (defense in depth).
    rules: z.record(z.string(), z.unknown()).optional(),
    enabled: z.boolean().optional(),
    priority: prioritySchema.optional(),
  })
  .strict()
  .superRefine((v, ctx) => {
    if (v.policyType !== undefined && v.rules !== undefined) {
      const parsed = rulesSchemas[v.policyType].safeParse(v.rules);
      if (!parsed.success) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['rules'],
          message: `Invalid rules for policy type "${v.policyType}": ${parsed.error.issues
            .map((i) => i.message)
            .join('; ')}`,
        });
      }
    }
    if (Object.keys(v).length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: [],
        message: 'At least one field must be provided',
      });
    }
  });

export const CreatePolicyGroupSchema = z
  .object({
    title: titleSchema,
    description: descriptionSchema.optional(),
  })
  .strict();

export const UpdatePolicyGroupSchema = z
  .object({
    title: titleSchema.optional(),
    description: z.string().max(2000).optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, 'At least one field must be provided');

export const AddGroupMemberSchema = z
  .object({
    policyId: z.string().uuid(),
    priorityOverride: prioritySchema.nullable().optional(),
  })
  .strict();

function httpError(code: string, message: string, statusCode = 400, details?: unknown): never {
  throw new HttpException(
    { statusCode, error: code, message, ...(details ? { details } : {}) },
    statusCode
  );
}

function requestIp(req: AuthenticatedRequest): string {
  return req.ip ?? req.socket?.remoteAddress ?? 'unknown';
}

function rejectPolicyFields(issues: readonly z.ZodIssue[], body: unknown): never {
  const aliases: Record<string, string> = {
    title: 'title',
    description: 'description',
    policyType: 'policyType',
    priority: 'priority',
    enabled: 'enabled',
    'rules.topics': 'items',
    'rules.actions': 'items',
    'rules.scopes': 'items',
    'rules.blockedTerms': 'items',
    'rules.tone': 'tone',
    'rules.language': 'language',
    'rules.maxLength': 'maxLength',
    'rules.requireSources': 'requireSources',
    'rules.format': 'format',
    'rules.maxRequests': 'maxRequests',
    'rules.windowSeconds': 'windowSeconds',
  };
  const paths = issues.map((issue) => issue.path.join('.'));
  if (
    paths.includes('rules') &&
    body &&
    typeof body === 'object' &&
    !Array.isArray(body) &&
    'policyType' in body &&
    'rules' in body &&
    POLICY_TYPES.includes(body.policyType as (typeof POLICY_TYPES)[number])
  ) {
    const rules = rulesSchemas[body.policyType as (typeof POLICY_TYPES)[number]].safeParse(
      body.rules
    );
    if (!rules.success)
      paths.push(...rules.error.issues.map((issue) => `rules.${issue.path.join('.')}`));
  }
  rejectContentFields(
    paths.map((path) => {
      const key = path.replace(/\.\d+$/, '');
      return { path: Object.hasOwn(aliases, key) ? [aliases[key]!] : [] };
    }),
    Object.values(aliases)
  );
}

/**
 * Admin endpoints for AI policy management (S-09.11, T-09.11.03).
 *
 * Security posture (mirrors the knowledge-bases controller T-09.11.02):
 * - Every route requires an authenticated session with the
 *   `admin:ai:policies` capability. Capabilities are read from current database roles. Centralized in one
 *   enforcement point per controller.
 * - All mutation endpoints additionally require recent step-up verification
 *   via `@RequiresStepUp()` (StepUpGuard).
 */
@ApiTags('Admin · AI Policies')
@ApiBearerAuth()
@UseGuards(SessionAuthGuard)
@Controller('api/admin/policies')
export class PoliciesController {
  constructor(private readonly service: AiPoliciesService) {}

  /** Single enforcement point for the `admin:ai:policies` capability. */
  private assertPolicyPermission(req: AuthenticatedRequest): void {
    if (!hasStaffPermission(req, 'admin:ai:policies')) {
      httpError(
        ErrorCodes.AUTHZ_FORBIDDEN.code,
        'Admin role required to manage AI policies',
        HttpStatus.FORBIDDEN
      );
    }
  }

  @Get()
  @ApiOperation({ summary: 'List AI policies (admin)' })
  @ApiResponse({ status: 200, description: 'All policies, newest first, with group counts.' })
  async list(@Req() req: AuthenticatedRequest): Promise<PolicyDto[]> {
    this.assertPolicyPermission(req);
    return this.service.listPolicies();
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a single AI policy (admin)' })
  @ApiResponse({ status: 200, description: 'The policy with its group memberships.' })
  async get(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: string
  ): Promise<PolicyDetailDto> {
    this.assertPolicyPermission(req);
    return this.service.getPolicy(id);
  }

  @Post()
  @HttpCode(201)
  @UseGuards(StepUpGuard)
  @RequiresStepUp()
  @ApiOperation({ summary: 'Create an AI policy (admin)' })
  @ApiResponse({ status: 201, description: 'AI policy created.' })
  @ApiZodBody(CreatePolicySchema.safeExtend({ rules: ruleInputs }))
  async create(
    @Req() req: AuthenticatedRequest,
    @Body() body: z.infer<typeof CreatePolicySchema>
  ): Promise<PolicyDto> {
    this.assertPolicyPermission(req);
    const parsed = CreatePolicySchema.safeParse(body);
    if (!parsed.success) {
      rejectPolicyFields(parsed.error.issues, body);
    }
    return this.service.createPolicy({
      title: parsed.data.title,
      description: parsed.data.description ?? '',
      policyType: parsed.data.policyType,
      rules: parsed.data.rules,
      ...(parsed.data.enabled !== undefined ? { enabled: parsed.data.enabled } : {}),
      ...(parsed.data.priority !== undefined ? { priority: parsed.data.priority } : {}),
      actorUserId: req.session.userId,
      session: req.session,
      ip: requestIp(req),
    });
  }

  @Put(':id')
  @HttpCode(200)
  @UseGuards(StepUpGuard)
  @RequiresStepUp()
  @ApiOperation({ summary: 'Update an AI policy (admin)' })
  @ApiResponse({ status: 200, description: 'AI policy updated.' })
  @ApiResponse({
    status: 400,
    description:
      'Validation failure. Error codes: VALIDATION_PARSE_ZOD (payload shape, with details[]), ' +
      'AI_POLICY_RULES_INVALID (rules incompatible with effective policy type, with details[]), ' +
      'AI_POLICY_TYPE_WITHOUT_RULES (policyType changed without a matching rules document).',
  })
  @ApiZodBody(UpdatePolicySchema.safeExtend({ rules: ruleInputs.optional() }))
  async update(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: z.infer<typeof UpdatePolicySchema>
  ): Promise<PolicyDto> {
    this.assertPolicyPermission(req);
    const parsed = UpdatePolicySchema.safeParse(body);
    if (!parsed.success) {
      rejectPolicyFields(parsed.error.issues, body);
    }
    return this.service.updatePolicy(id, {
      ...(parsed.data.title !== undefined ? { title: parsed.data.title } : {}),
      ...(parsed.data.description !== undefined ? { description: parsed.data.description } : {}),
      ...(parsed.data.policyType !== undefined ? { policyType: parsed.data.policyType } : {}),
      ...(parsed.data.rules !== undefined ? { rules: parsed.data.rules } : {}),
      ...(parsed.data.enabled !== undefined ? { enabled: parsed.data.enabled } : {}),
      ...(parsed.data.priority !== undefined ? { priority: parsed.data.priority } : {}),
      actorUserId: req.session.userId,
      session: req.session,
      ip: requestIp(req),
    });
  }

  @ApiEmptyCommandBody()
  @Delete(':id')
  @HttpCode(204)
  @UseGuards(StepUpGuard)
  @RequiresStepUp()
  @ApiOperation({ summary: 'Delete an AI policy (admin)' })
  @ApiResponse({ status: 204, description: 'AI policy deleted (memberships cascaded).' })
  async remove(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body?: unknown
  ): Promise<void> {
    this.assertPolicyPermission(req);
    assertEmptyCommandBody(body);
    return this.service.removePolicy(id, req.session.userId, requestIp(req), req.session);
  }
}

/**
 * Admin endpoints for AI policy group management (S-09.11, T-09.11.03).
 * Same permission + step-up posture as {@link PoliciesController}.
 */
@ApiTags('Admin · AI Policy Groups')
@ApiBearerAuth()
@UseGuards(SessionAuthGuard)
@Controller('api/admin/policy-groups')
export class PolicyGroupsController {
  constructor(private readonly service: AiPoliciesService) {}

  private assertPolicyPermission(req: AuthenticatedRequest): void {
    if (!hasStaffPermission(req, 'admin:ai:policies')) {
      httpError(
        ErrorCodes.AUTHZ_FORBIDDEN.code,
        'Admin role required to manage AI policy groups',
        HttpStatus.FORBIDDEN
      );
    }
  }

  @Get()
  @ApiOperation({ summary: 'List AI policy groups (admin)' })
  @ApiResponse({ status: 200, description: 'All groups, newest first, with member counts.' })
  async list(@Req() req: AuthenticatedRequest): Promise<PolicyGroupDto[]> {
    this.assertPolicyPermission(req);
    return this.service.listGroups();
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a single AI policy group (admin)' })
  @ApiResponse({ status: 200, description: 'The group with its member policies.' })
  async get(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: string
  ): Promise<PolicyGroupDetailDto> {
    this.assertPolicyPermission(req);
    return this.service.getGroup(id);
  }

  @Post()
  @HttpCode(201)
  @UseGuards(StepUpGuard)
  @RequiresStepUp()
  @ApiOperation({ summary: 'Create an AI policy group (admin)' })
  @ApiResponse({ status: 201, description: 'AI policy group created.' })
  @ApiZodBody(CreatePolicyGroupSchema)
  async create(
    @Req() req: AuthenticatedRequest,
    @Body() body: z.infer<typeof CreatePolicyGroupSchema>
  ): Promise<PolicyGroupDto> {
    this.assertPolicyPermission(req);
    const parsed = CreatePolicyGroupSchema.safeParse(body);
    if (!parsed.success) {
      rejectContentFields(parsed.error.issues, ['title', 'description']);
    }
    return this.service.createGroup({
      title: parsed.data.title,
      description: parsed.data.description ?? '',
      actorUserId: req.session.userId,
      session: req.session,
      ip: requestIp(req),
    });
  }

  @Put(':id')
  @HttpCode(200)
  @UseGuards(StepUpGuard)
  @RequiresStepUp()
  @ApiOperation({ summary: 'Update an AI policy group (admin)' })
  @ApiResponse({ status: 200, description: 'AI policy group updated.' })
  @ApiZodBody(UpdatePolicyGroupSchema)
  async update(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: z.infer<typeof UpdatePolicyGroupSchema>
  ): Promise<PolicyGroupDto> {
    this.assertPolicyPermission(req);
    const parsed = UpdatePolicyGroupSchema.safeParse(body);
    if (!parsed.success) {
      rejectContentFields(parsed.error.issues, ['title', 'description']);
    }
    return this.service.updateGroup(id, {
      ...(parsed.data.title !== undefined ? { title: parsed.data.title } : {}),
      ...(parsed.data.description !== undefined ? { description: parsed.data.description } : {}),
      actorUserId: req.session.userId,
      session: req.session,
      ip: requestIp(req),
    });
  }

  @ApiEmptyCommandBody()
  @Delete(':id')
  @HttpCode(204)
  @UseGuards(StepUpGuard)
  @RequiresStepUp()
  @ApiOperation({ summary: 'Delete an AI policy group (admin)' })
  @ApiResponse({ status: 204, description: 'AI policy group deleted (memberships cascaded).' })
  async remove(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body?: unknown
  ): Promise<void> {
    this.assertPolicyPermission(req);
    assertEmptyCommandBody(body);
    return this.service.removeGroup(id, req.session.userId, requestIp(req), req.session);
  }

  @Post(':id/members')
  @HttpCode(204)
  @UseGuards(StepUpGuard)
  @RequiresStepUp()
  @ApiOperation({
    summary: 'Link an AI policy into a policy group (admin)',
    description: 'Both the group and the policy must exist. Idempotent.',
  })
  @ApiResponse({ status: 204, description: 'Policy linked into group.' })
  @ApiZodBody(AddGroupMemberSchema)
  async addMember(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: z.infer<typeof AddGroupMemberSchema>
  ): Promise<void> {
    this.assertPolicyPermission(req);
    const parsed = AddGroupMemberSchema.safeParse(body);
    if (!parsed.success) {
      rejectContentFields(parsed.error.issues, ['policyId', 'priorityOverride']);
    }
    return this.service.addGroupMember({
      groupId: id,
      policyId: parsed.data.policyId,
      ...(parsed.data.priorityOverride !== undefined
        ? { priorityOverride: parsed.data.priorityOverride }
        : {}),
      actorUserId: req.session.userId,
      session: req.session,
      ip: requestIp(req),
    });
  }

  @ApiEmptyCommandBody()
  @Delete(':id/members/:policyId')
  @HttpCode(204)
  @UseGuards(StepUpGuard)
  @RequiresStepUp()
  @ApiOperation({
    summary: 'Remove an AI policy from a policy group (admin)',
    description:
      'Removing a policy that is not a member of the group returns 404. ' +
      'Unlike the idempotent add-member link, removal is assertive so callers ' +
      'can tell a real member change from a no-op.',
  })
  @ApiResponse({ status: 204, description: 'Policy removed from group.' })
  async removeMember(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('policyId', new ParseUUIDPipe()) policyId: string,
    @Body() body?: unknown
  ): Promise<void> {
    this.assertPolicyPermission(req);
    assertEmptyCommandBody(body);
    return this.service.removeGroupMember(
      id,
      policyId,
      req.session.userId,
      requestIp(req),
      req.session
    );
  }
}
