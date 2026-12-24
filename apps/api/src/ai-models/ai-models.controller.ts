import { ApiZodBody } from '../openapi/zod-body.decorator.js';
import { hasStaffPermission } from '../session/staff-permissions.js';
import { rejectContentFields } from '../admin/content-input-fields.js';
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
import { ApiBearerAuth, ApiBody, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { ErrorCodes } from '@barghsa/shared/errors';
import { ApiEmptyCommandBody, assertEmptyCommandBody } from '../common/empty-command-body.js';
import { SessionAuthGuard, type AuthenticatedRequest } from '../session/session.guard.js';
import { StepUpGuard, RequiresStepUp } from '../session/step-up.guard.js';
import { RateLimit } from '../rate-limit/rate-limit.decorator.js';
import {
  AiModelsService,
  AI_MODEL_PROVIDER_TYPES,
  type AiModelDto,
  type AiModelBudgetInput,
  type TestAiModelResult,
} from './ai-models.service.js';

/** Shared url refinement: http(s), non-empty after trim. */
const baseUrlSchema = z
  .string()
  .trim()
  .min(1, 'Base URL is required')
  .max(500)
  .refine((v) => {
    try {
      const url = new URL(v);
      return (
        (url.protocol === 'http:' || url.protocol === 'https:') &&
        !url.username &&
        !url.password &&
        !url.search &&
        !url.hash
      );
    } catch {
      return false;
    }
  }, 'Base URL must be an http(s) URL');

const modelConfigSchema = z.strictObject({
  max_tokens: z.number().int().min(1).max(4096),
  temperature: z.number().min(0).max(2),
});

export const CreateAiModelSchema = z.strictObject({
  title: z.string().trim().min(1, 'Title is required').max(120),
  providerType: z.enum(AI_MODEL_PROVIDER_TYPES, {
    message: 'Provider type is required',
  }),
  baseUrl: baseUrlSchema,
  modelName: z.string().trim().min(1, 'Model name is required').max(200),
  config: modelConfigSchema.optional(),
  apiToken: z.string().max(4000).optional(),
});

export const UpdateAiModelSchema = z
  .strictObject({
    title: z.string().trim().min(1).max(120).optional(),
    providerType: z.enum(AI_MODEL_PROVIDER_TYPES).optional(),
    baseUrl: baseUrlSchema.optional(),
    modelName: z.string().trim().min(1).max(200).optional(),
    config: modelConfigSchema.optional(),
    isEnabled: z.boolean().optional(),
    apiToken: z.string().max(4000).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, 'At least one field must be provided');

export const AiModelBudgetSchema = z
  .strictObject({
    monthlyTokenLimit: z.number().int().positive().max(1_000_000_000).nullable(),
    monthlyCostLimitMicros: z.number().int().positive().max(1_000_000_000_000).nullable(),
    inputPricePerMillionMicros: z.number().int().min(0).max(1_000_000_000),
    outputPricePerMillionMicros: z.number().int().min(0).max(1_000_000_000),
  })
  .superRefine((value, ctx) => {
    if (value.monthlyCostLimitMicros === null) return;
    for (const field of ['inputPricePerMillionMicros', 'outputPricePerMillionMicros'] as const)
      if (value[field] <= 0)
        ctx.addIssue({
          code: 'custom',
          path: [field],
          message: 'A cost limit requires a positive price',
        });
  });

const modelFields = {
  title: 'title',
  providerType: 'providerType',
  baseUrl: 'baseUrl',
  modelName: 'modelName',
  apiToken: 'apiToken',
  'config.max_tokens': 'maxTokens',
  'config.temperature': 'temperature',
};
const budgetFields = {
  monthlyTokenLimit: 'monthlyTokenLimit',
  monthlyCostLimitMicros: 'monthlyCostUsd',
  inputPricePerMillionMicros: 'inputPriceUsd',
  outputPricePerMillionMicros: 'outputPriceUsd',
};
/** Only the owning form's public identifiers leave the validator. */
function rejectFields(
  issues: readonly { path: readonly PropertyKey[] }[],
  aliases: Record<string, string>
): never {
  rejectContentFields(
    issues.map((issue) => {
      const path = issue.path.join('.');
      return { path: Object.hasOwn(aliases, path) ? [aliases[path]!] : [] };
    }),
    Object.values(aliases)
  );
}

function httpError(code: string, message: string, statusCode = 400): never {
  throw new HttpException({ statusCode, error: code, message }, statusCode);
}

function requestIp(req: AuthenticatedRequest): string {
  return req.ip ?? req.socket?.remoteAddress ?? 'unknown';
}

/**
 * Admin endpoints for AI model management (S-09.11, T-09.11.01).
 *
 * Security posture (mirrors the provider-config controllers T-09.06.x):
 * - Every route requires an authenticated session with the
 *   `admin:ai:models` capability. Capabilities are read from current database roles. Centralized in one enforcement point.
 * - All mutation endpoints additionally require recent step-up verification
 *   via `@RequiresStepUp()` (StepUpGuard).
 * - API tokens are write-only: they are accepted on create/update, encrypted
 *   at rest, and only ever returned as a masked display value.
 */
@ApiTags('Admin · AI Models')
@ApiBearerAuth()
@UseGuards(SessionAuthGuard)
@Controller('api/admin/ai-models')
export class AiModelsController {
  constructor(private readonly service: AiModelsService) {}

  /** Single enforcement point for the `admin:ai:models` capability. */
  private assertAiModelsPermission(req: AuthenticatedRequest): void {
    if (!hasStaffPermission(req, 'admin:ai:models')) {
      httpError(
        ErrorCodes.AUTHZ_FORBIDDEN.code,
        'Admin role required to manage AI models',
        HttpStatus.FORBIDDEN
      );
    }
  }

  @Get()
  @ApiOperation({ summary: 'List AI models (admin)' })
  @ApiResponse({ status: 200, description: 'All AI models, newest first, tokens masked.' })
  async list(@Req() req: AuthenticatedRequest): Promise<AiModelDto[]> {
    this.assertAiModelsPermission(req);
    return this.service.list();
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a single AI model (admin)' })
  @ApiResponse({ status: 200, description: 'The AI model with its masked token.' })
  async get(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: string
  ): Promise<AiModelDto> {
    this.assertAiModelsPermission(req);
    return this.service.get(id);
  }

  @Post()
  @HttpCode(201)
  @UseGuards(StepUpGuard)
  @RequiresStepUp()
  @ApiOperation({ summary: 'Create an AI model (admin)' })
  @ApiResponse({ status: 201, description: 'AI model created (token stored encrypted).' })
  @ApiZodBody(CreateAiModelSchema)
  async create(
    @Req() req: AuthenticatedRequest,
    @Body() body: z.infer<typeof CreateAiModelSchema>
  ): Promise<AiModelDto> {
    this.assertAiModelsPermission(req);
    const parsed = CreateAiModelSchema.safeParse(body);
    if (!parsed.success) rejectFields(parsed.error.issues, modelFields);
    return this.service.create({
      title: parsed.data.title,
      providerType: parsed.data.providerType,
      baseUrl: parsed.data.baseUrl,
      modelName: parsed.data.modelName,
      ...(parsed.data.config !== undefined ? { config: parsed.data.config } : {}),
      ...(parsed.data.apiToken !== undefined ? { apiToken: parsed.data.apiToken } : {}),
      actorUserId: req.session.userId,
      session: req.session,
      ip: requestIp(req),
    });
  }

  @Put(':id')
  @HttpCode(200)
  @UseGuards(StepUpGuard)
  @RequiresStepUp()
  @ApiOperation({
    summary: 'Update an AI model (admin)',
    description:
      'Partial update. apiToken semantics: omit = unchanged, masked ' +
      'placeholder = unchanged, empty string = clear, anything else = new ' +
      'token (encrypted at rest). Changing base URL or provider with a stored token requires explicit token re-entry or clearing.',
  })
  @ApiResponse({ status: 200, description: 'AI model updated (masked token preserved).' })
  @ApiZodBody(UpdateAiModelSchema)
  async update(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: z.infer<typeof UpdateAiModelSchema>
  ): Promise<AiModelDto> {
    this.assertAiModelsPermission(req);
    const parsed = UpdateAiModelSchema.safeParse(body);
    if (!parsed.success) rejectFields(parsed.error.issues, modelFields);
    return this.service.update(id, {
      ...(parsed.data.title !== undefined ? { title: parsed.data.title } : {}),
      ...(parsed.data.providerType !== undefined ? { providerType: parsed.data.providerType } : {}),
      ...(parsed.data.baseUrl !== undefined ? { baseUrl: parsed.data.baseUrl } : {}),
      ...(parsed.data.modelName !== undefined ? { modelName: parsed.data.modelName } : {}),
      ...(parsed.data.config !== undefined ? { config: parsed.data.config } : {}),
      ...(parsed.data.isEnabled !== undefined ? { isEnabled: parsed.data.isEnabled } : {}),
      ...(parsed.data.apiToken !== undefined ? { apiToken: parsed.data.apiToken } : {}),
      actorUserId: req.session.userId,
      session: req.session,
      ip: requestIp(req),
    });
  }

  @Put(':id/budget')
  @HttpCode(200)
  @UseGuards(StepUpGuard)
  @RequiresStepUp()
  @ApiOperation({ summary: 'Configure monthly token and USD cost limits for an AI model' })
  @ApiBody({
    schema: {
      type: 'object',
      additionalProperties: false,
      required: [
        'monthlyTokenLimit',
        'monthlyCostLimitMicros',
        'inputPricePerMillionMicros',
        'outputPricePerMillionMicros',
      ],
      properties: {
        monthlyTokenLimit: { type: 'integer', nullable: true, minimum: 1, maximum: 1_000_000_000 },
        monthlyCostLimitMicros: {
          type: 'integer',
          nullable: true,
          minimum: 1,
          maximum: 1_000_000_000_000,
        },
        inputPricePerMillionMicros: { type: 'integer', minimum: 0, maximum: 1_000_000_000 },
        outputPricePerMillionMicros: { type: 'integer', minimum: 0, maximum: 1_000_000_000 },
      },
    },
  })
  @ApiResponse({ status: 200, description: 'Updated model with current budget and usage.' })
  async setBudget(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: AiModelBudgetInput
  ): Promise<AiModelDto> {
    this.assertAiModelsPermission(req);
    const parsed = AiModelBudgetSchema.safeParse(body);
    if (!parsed.success) rejectFields(parsed.error.issues, budgetFields);
    return this.service.setBudget(id, parsed.data, req.session.userId, requestIp(req), req.session);
  }

  @ApiEmptyCommandBody()
  @Delete(':id')
  @HttpCode(204)
  @UseGuards(StepUpGuard)
  @RequiresStepUp()
  @ApiOperation({ summary: 'Delete an AI model (admin)' })
  @ApiResponse({ status: 204, description: 'AI model deleted.' })
  async remove(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body?: unknown
  ): Promise<void> {
    this.assertAiModelsPermission(req);
    assertEmptyCommandBody(body);
    return this.service.remove(id, req.session.userId, requestIp(req), req.session);
  }

  @ApiEmptyCommandBody()
  @Post(':id/test')
  @HttpCode(200)
  @UseGuards(StepUpGuard)
  @RequiresStepUp()
  @RateLimit({ namespace: 'ai-models:test', limit: 20, windowMs: 60_000 })
  @ApiOperation({
    summary: 'Test the connection to an AI model endpoint (admin)',
    description:
      'Queues a minimal worker request against the configured provider (SSRF-guarded), ' +
      'persists the outcome as the model status, and returns a truncated ' +
      'response preview. The API token is never returned. An unavailable worker returns 504 after the configured wait budget.',
  })
  @ApiResponse({ status: 200, description: 'Test outcome + refreshed model.' })
  async test(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body?: unknown
  ): Promise<TestAiModelResult> {
    this.assertAiModelsPermission(req);
    assertEmptyCommandBody(body);
    return this.service.test(id, req.session.userId, requestIp(req), req.session);
  }
}
