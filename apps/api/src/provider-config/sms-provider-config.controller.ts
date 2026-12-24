import {
  assertProviderLifecycleBody,
  providerInputError,
  emptyLifecycleBody,
} from './provider-input-fields';
import { hasStaffPermission } from '../session/staff-permissions.js';
import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpException,
  Param,
  Post,
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ApiZodBody } from '../openapi/zod-body.decorator.js';
import { z } from 'zod';
import { ErrorCodes } from '@barghsa/shared/errors';
import {
  SmsProviderConfigService,
  type CreateSmsProviderInput,
  type SmsProviderConfigResult,
  type UpdateSmsProviderInput,
} from './sms-provider-config.service';
import { SmsirConfigSchema, SmsirTemplateMappingSchema } from './smsir-config.schema';
import { SessionAuthGuard } from '../session/session.guard';
import type { AuthenticatedRequest } from '../session/session.guard';
import { StepUpGuard, RequiresStepUp } from '../session/step-up.guard';

const SmsirCommandConfigSchema = SmsirConfigSchema.strict().extend({
  template_mappings: z.array(SmsirTemplateMappingSchema.strict()).max(256).optional(),
});

export const CreateSmsProviderSchema = z.strictObject({
  label: z.string().trim().min(1).max(120),
  config: SmsirCommandConfigSchema,
});

export const UpdateSmsProviderSchema = z.strictObject({
  label: z.string().trim().min(1).max(120).optional(),
  config: SmsirCommandConfigSchema.partial().optional(),
});

export const RecordSmsTestSchema = z.strictObject({
  passed: z.boolean(),
  error: z.string().max(1000).optional(),
});

/**
 * `recipient` is the admin's
 * verified mobile number to receive the real test SMS messages; `eventKey`
 * selects which mapping runs first. Every configured mapping must pass.
 */
export const TestConnectionSmsSchema = z.strictObject({
  recipient: z
    .string()
    .trim()
    .regex(/^\+?[1-9][0-9]{9,14}$/, 'Recipient must be a valid mobile number'),
  eventKey: z.string().min(1).max(128).optional(),
});

function httpError(code: string, message: string, statusCode = 409): never {
  throw new HttpException({ statusCode, error: code, message }, statusCode);
}

/**
 * Admin endpoints for SMS.ir provider configuration & lifecycle (T-09.06.02).
 *
 * Mirrors the email provider config controller (T-05.06.x / T-09.06.01) and
 * applies the same security posture:
 * - Every route requires an authenticated session with the
 *   `admin:notification-providers:edit` capability from current database roles.
 * - All mutation endpoints additionally require recent step-up verification via
 *   `@RequiresStepUp()` (StepUpGuard).
 *
 * The SMS.ir base URL is application-managed and not exposed here; the admin
 * surface edits credential/limit/template-mapping fields only.
 */
@ApiTags('Admin · SMS Provider')
@ApiBearerAuth()
@UseGuards(SessionAuthGuard)
@Controller('api/admin/sms-providers')
export class SmsProviderConfigController {
  constructor(private readonly service: SmsProviderConfigService) {}

  /** Same capability gate as the email provider controller (T-09.06.01). */
  private assertProviderEditPermission(req: AuthenticatedRequest): void {
    if (!hasStaffPermission(req, 'admin:notification-providers:edit')) {
      httpError('AUTHZ:FORBIDDEN', 'Admin role required to manage notification providers', 403);
    }
  }

  @Get()
  @ApiOperation({ summary: 'List SMS provider configurations' })
  @ApiResponse({ status: 200, description: 'All provider configs, newest first.' })
  async list(@Req() req: AuthenticatedRequest): Promise<SmsProviderConfigResult[]> {
    this.assertProviderEditPermission(req);
    return this.service.list();
  }

  @Get('template-event-keys')
  @ApiOperation({ summary: 'List event keys with a live notification template for SMS mapping' })
  @ApiResponse({
    status: 200,
    description: 'Set of event keys the admin can map to an SMS.ir template.',
  })
  async templateEventKeys(@Req() req: AuthenticatedRequest): Promise<string[]> {
    this.assertProviderEditPermission(req);
    return [...(await this.service.availableTemplateEventKeys())];
  }

  @Get('template-variable-choices')
  @ApiOperation({ summary: 'List active SMS template variable names by event and locale' })
  @ApiResponse({ status: 200, description: 'Allowlisted names only; no template bodies or data.' })
  async templateVariableChoices(@Req() req: AuthenticatedRequest) {
    this.assertProviderEditPermission(req);
    return this.service.availableTemplateVariableChoices();
  }

  @Post()
  @HttpCode(201)
  @UseGuards(StepUpGuard)
  @RequiresStepUp()
  @ApiOperation({ summary: 'Create a draft SMS.ir provider configuration' })
  @ApiZodBody(CreateSmsProviderSchema)
  async create(
    @Req() req: AuthenticatedRequest,
    @Body() body: z.infer<typeof CreateSmsProviderSchema>
  ): Promise<SmsProviderConfigResult> {
    this.assertProviderEditPermission(req);
    const parsed = CreateSmsProviderSchema.safeParse(body);
    if (!parsed.success) {
      throw providerInputError(parsed.error.issues, 'sms');
    }
    const input: CreateSmsProviderInput = {
      label: parsed.data.label,
      config: parsed.data.config,
      createdBy: req.session.userId,
    };
    return this.service.create(input, req.session);
  }

  @Put(':id')
  @HttpCode(200)
  @UseGuards(StepUpGuard)
  @RequiresStepUp()
  @ApiOperation({ summary: 'Update a draft SMS.ir provider configuration' })
  @ApiZodBody(UpdateSmsProviderSchema)
  async update(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: z.infer<typeof UpdateSmsProviderSchema>
  ): Promise<SmsProviderConfigResult> {
    this.assertProviderEditPermission(req);
    const parsed = UpdateSmsProviderSchema.safeParse(body);
    if (!parsed.success) {
      throw providerInputError(parsed.error.issues, 'sms');
    }
    const input: UpdateSmsProviderInput = {};
    if (parsed.data.label !== undefined) input.label = parsed.data.label;
    if (parsed.data.config !== undefined) input.config = parsed.data.config;
    return this.service.update(id, input, req.session.userId, req.session);
  }

  @Post(':id/test')
  @HttpCode(200)
  @UseGuards(StepUpGuard)
  @RequiresStepUp()
  @ApiOperation({ summary: 'Reject client-supplied test results', deprecated: true })
  @ApiResponse({ status: 409, description: 'Use the live test-connection endpoint.' })
  @ApiZodBody(RecordSmsTestSchema)
  async recordTest(
    @Req() req: AuthenticatedRequest,
    @Param('id') _id: string,
    @Body() body: z.infer<typeof RecordSmsTestSchema>
  ): Promise<SmsProviderConfigResult> {
    this.assertProviderEditPermission(req);
    const parsed = RecordSmsTestSchema.safeParse(body);
    if (!parsed.success) {
      throw new HttpException(
        { statusCode: 400, error: ErrorCodes.VALIDATION_PARSE_ZOD.code },
        400
      );
    }
    throw new HttpException(
      {
        statusCode: 409,
        error: 'PROVIDER_SERVER_TEST_REQUIRED',
        message: 'Run a live connection test; client-supplied results cannot authorize activation.',
      },
      409
    );
  }

  @Post(':id/test-connection')
  @HttpCode(200)
  @UseGuards(StepUpGuard)
  @RequiresStepUp()
  @ApiOperation({
    summary: 'Run a live SMS.ir credential/template check and record the outcome',
    description:
      'Validates draft SMS.ir credentials and credit, then sends through every configured mapping ' +
      'to the entered recipient, which must match the current staff member’s verified mobile. ' +
      'An eventKey runs that mapping first. ' +
      'Activation requires successful delivery through all mappings for the saved configuration.',
  })
  @ApiZodBody(TestConnectionSmsSchema)
  @ApiResponse({ status: 200, description: 'Test outcome with the updated config state.' })
  async testConnection(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: unknown
  ): Promise<SmsProviderConfigResult & { test: { ok: boolean; error: string | null } }> {
    this.assertProviderEditPermission(req);
    const parsed = TestConnectionSmsSchema.safeParse(body);
    if (!parsed.success) {
      throw new HttpException(
        { statusCode: 400, error: ErrorCodes.VALIDATION_PARSE_ZOD.code },
        400
      );
    }
    const { ok, error, result } = await this.service.testConnection(
      id,
      parsed.data.recipient,
      parsed.data.eventKey,
      req.session.userId,
      req.session
    );
    return { ...result, test: { ok, error } };
  }

  @Post(':id/activate')
  @HttpCode(200)
  @UseGuards(StepUpGuard)
  @RequiresStepUp()
  @ApiOperation({ summary: 'Activate a tested draft SMS provider configuration' })
  @ApiZodBody(emptyLifecycleBody.unwrap(), { required: false })
  async activate(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body?: unknown
  ): Promise<SmsProviderConfigResult> {
    this.assertProviderEditPermission(req);
    assertProviderLifecycleBody(body);
    return this.service.activate(id, req.session.userId, req.session);
  }

  @Post(':id/disable')
  @HttpCode(200)
  @UseGuards(StepUpGuard)
  @RequiresStepUp()
  @ApiOperation({ summary: 'Disable an SMS provider configuration' })
  @ApiZodBody(emptyLifecycleBody.unwrap(), { required: false })
  disable(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body?: unknown
  ): Promise<SmsProviderConfigResult> {
    this.assertProviderEditPermission(req);
    assertProviderLifecycleBody(body);
    return this.service.disable(id, req.session.userId, req.session);
  }

  @Post(':id/rollback')
  @HttpCode(200)
  @UseGuards(StepUpGuard)
  @RequiresStepUp()
  @ApiOperation({ summary: 'Restore a historical SMS provider version as a draft' })
  @ApiZodBody(emptyLifecycleBody.unwrap(), { required: false })
  rollback(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body?: unknown
  ): Promise<SmsProviderConfigResult> {
    this.assertProviderEditPermission(req);
    assertProviderLifecycleBody(body);
    return this.service.rollback(id, req.session.userId, req.session);
  }
}
