import { rejectContentFields } from './content-input-fields.js';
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
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiBody, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ApiZodBody } from '../openapi/zod-body.decorator.js';
import { z } from 'zod';
import { ErrorCodes } from '@barghsa/shared/errors';
import { assertEmptyCommandBody } from '../common/empty-command-body.js';
import {
  CONTRACT_TEMPLATE_STATUSES,
  type ContractTemplateDto,
  type ContractTemplateDetailDto,
  type ContractTemplateVersionDto,
} from '@barghsa/shared/admin';
import { SessionAuthGuard, type AuthenticatedRequest } from '../session/session.guard.js';
import { StepUpGuard, RequiresStepUp } from '../session/step-up.guard.js';
import {
  ContractTemplateService,
  MAX_TEMPLATE_FILE_SIZE,
  templateFileTooLarge,
} from './contract-template.service.js';
import { recheckStaffAuthorityAfter } from './staff-read-authority.js';

// ─── Validation schemas ────────────────────────────────────────────────────

const statusSchema = z.enum(CONTRACT_TEMPLATE_STATUSES);
const nameSchema = z
  .string()
  .trim()
  .min(1, 'name is required')
  .max(200, 'name must be 200 characters or fewer');

const CreateContractTemplateSchema = z
  .object({
    name: nameSchema,
    description: z.string().max(2000, 'description must be 2000 characters or fewer').optional(),
  })
  .strict();

const UpdateContractTemplateSchema = z
  .object({
    name: nameSchema.optional(),
    description: z
      .union([z.string().max(2000, 'description must be 2000 characters or fewer'), z.null()])
      .optional(),
    status: statusSchema.optional(),
  })
  .strict();

const UploadVersionSchema = z
  .object({
    fileName: z.string().min(1, 'fileName is required').max(255, 'fileName is too long'),
    contentType: z
      .string()
      .max(100, 'contentType is too long')
      .refine(
        (t) => /^text\/[a-z0-9.+-]+$/i.test(t),
        'Only text/* content types are accepted for placeholder extraction'
      )
      .optional()
      .default('text/plain'),
    content: z
      .string()
      .max(MAX_TEMPLATE_FILE_SIZE)
      .describe('Template text, also subject to the UTF-8 byte limit'),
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

function assertUuid(id: string, label = 'id'): void {
  const parsed = z.string().uuid('Expected a UUID').safeParse(id);
  if (!parsed.success) {
    httpError(ErrorCodes.VALIDATION_PARSE_ZOD.code, `Invalid ${label}: expected a UUID`, 400);
  }
}

function validationDetails(issues: z.ZodIssue[]): Array<{ path: string; message: string }> {
  return issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message }));
}

/**
 * Admin endpoints for contract template management (T-09.12.04) — API
 * slice.
 *
 * Security posture (mirrors the S-09 admin controllers):
 * - Every route requires an authenticated session with the
 *   `admin:documents:edit` capability. Capabilities are read from current database roles.
 * - All mutation endpoints require recent step-up verification via
 *   `@RequiresStepUp()` — template uploads can inject markup that may
 *   be rendered in generated contracts, so writes are guarded.
 *
 * The staff UI provides metadata editing, immutable version uploads and history.
 */
@ApiTags('Admin · Contract Templates')
@ApiBearerAuth()
@UseGuards(SessionAuthGuard)
@Controller('api/admin/contract-templates')
export class ContractTemplateController {
  constructor(private readonly service: ContractTemplateService) {}

  /** Single enforcement point for the `admin:documents:edit` capability. */
  private assertDocumentsPermission(req: AuthenticatedRequest): void {
    if (!hasStaffPermission(req, 'admin:documents:edit')) {
      httpError(
        ErrorCodes.AUTHZ_FORBIDDEN.code,
        'Admin role required to manage contract templates',
        HttpStatus.FORBIDDEN
      );
    }
  }

  @Get()
  @ApiOperation({
    summary: 'List contract templates (admin)',
    description: 'Newest first, with version count and the latest version of each template.',
  })
  @ApiResponse({ status: 200, description: 'Contract templates.' })
  async list(@Req() req: AuthenticatedRequest): Promise<ContractTemplateDto[]> {
    this.assertDocumentsPermission(req);
    return recheckStaffAuthorityAfter(req.session, 'admin:documents:edit', () =>
      this.service.list()
    );
  }

  @Get(':id')
  @ApiOperation({
    summary: 'Get a contract template with full version history (admin)',
    description: 'All versions, oldest first, including the placeholders extracted at upload time.',
  })
  @ApiResponse({ status: 200, description: 'The contract template with versions.' })
  async get(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string
  ): Promise<ContractTemplateDetailDto> {
    this.assertDocumentsPermission(req);
    assertUuid(id);
    return recheckStaffAuthorityAfter(req.session, 'admin:documents:edit', () =>
      this.service.get(id)
    );
  }

  @Get(':id/versions/:version/preview')
  @ApiOperation({
    summary: 'Read a bounded plain-text preview of a saved contract template version',
  })
  @ApiResponse({ status: 200, description: 'The selected template version and its text preview.' })
  @ApiResponse({ status: 404, description: 'Template or version not found.' })
  @ApiResponse({ status: 503, description: 'Stored version could not be read.' })
  async previewVersion(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Param('version') version: string
  ) {
    this.assertDocumentsPermission(req);
    assertUuid(id);
    const versionNumber = Number(version);
    if (!/^[1-9][0-9]*$/.test(version) || !Number.isSafeInteger(versionNumber))
      httpError(ErrorCodes.VALIDATION_PARSE_ZOD.code, 'Invalid template version number', 400);
    return recheckStaffAuthorityAfter(req.session, 'admin:documents:edit', () =>
      this.service.previewVersion(id, versionNumber)
    );
  }

  @Post()
  @HttpCode(201)
  @UseGuards(StepUpGuard)
  @RequiresStepUp()
  @ApiOperation({
    summary: 'Create a contract template (admin)',
    description:
      'Creates the template metadata (name, optional description). Names are trimmed and ' +
      'case-insensitively unique (409 on duplicate). Upload a file via ' +
      'POST /:id/versions afterward.',
  })
  @ApiResponse({ status: 201, description: 'Contract template created.' })
  @ApiZodBody(CreateContractTemplateSchema)
  async create(
    @Req() req: AuthenticatedRequest,
    @Body() body: z.infer<typeof CreateContractTemplateSchema>
  ): Promise<ContractTemplateDto> {
    this.assertDocumentsPermission(req);
    const parsed = CreateContractTemplateSchema.safeParse(body);
    if (!parsed.success) {
      rejectContentFields(parsed.error.issues, ['name', 'description', 'status']);
    }
    return this.service.create({
      name: parsed.data.name,
      ...(parsed.data.description !== undefined ? { description: parsed.data.description } : {}),
      actor: req.session,
      ip: requestIp(req),
    });
  }

  @Patch(':id')
  @HttpCode(200)
  @UseGuards(StepUpGuard)
  @RequiresStepUp()
  @ApiOperation({
    summary: 'Update a contract template (admin)',
    description:
      'Only provided fields change: name (re-checks case-insensitive uniqueness), ' +
      'description, status. Setting status=inactive archives a versioned template (the ' +
      'archival path — versioned templates cannot be hard-deleted).',
  })
  @ApiResponse({ status: 200, description: 'Contract template updated.' })
  @ApiZodBody(UpdateContractTemplateSchema, { required: false })
  async update(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body?: unknown
  ): Promise<ContractTemplateDto> {
    this.assertDocumentsPermission(req);
    assertUuid(id);
    const parsed = UpdateContractTemplateSchema.safeParse(body === undefined ? {} : body);
    if (!parsed.success) {
      rejectContentFields(parsed.error.issues, ['name', 'description', 'status']);
    }
    const data = parsed.data;
    return this.service.update(id, {
      ...(data.name !== undefined ? { name: data.name } : {}),
      ...(data.description !== undefined ? { description: data.description } : {}),
      ...(data.status !== undefined ? { status: data.status } : {}),
      actor: req.session,
      ip: requestIp(req),
    });
  }

  @Post(':id/versions')
  @HttpCode(201)
  @UseGuards(StepUpGuard)
  @RequiresStepUp()
  @ApiOperation({
    summary: 'Upload a new template version (admin)',
    description:
      'Stores the file in object storage, extracts placeholders ({{name}}) from its content, ' +
      'and appends an append-only version. Prior versions and their files are preserved as the ' +
      'archive of previous versions. Requires object storage to be configured.',
  })
  @ApiResponse({
    status: 201,
    description: 'New template version uploaded with extracted placeholders.',
  })
  @ApiZodBody(UploadVersionSchema)
  async uploadVersion(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: z.infer<typeof UploadVersionSchema>
  ): Promise<ContractTemplateVersionDto> {
    this.assertDocumentsPermission(req);
    assertUuid(id);
    const parsed = UploadVersionSchema.safeParse(body);
    if (!parsed.success) {
      // Zod counts string units. Keep the same 413 as the service's UTF-8 byte check.
      if (
        parsed.error.issues.some((issue) => issue.code === 'too_big' && issue.path[0] === 'content')
      )
        throw templateFileTooLarge();
      httpError(
        ErrorCodes.VALIDATION_PARSE_ZOD.code,
        'Invalid contract template version payload',
        400,
        validationDetails(parsed.error.issues)
      );
    }
    return this.service.uploadVersion(id, {
      fileName: parsed.data.fileName,
      contentType: parsed.data.contentType,
      content: parsed.data.content,
      actor: req.session,
      ip: requestIp(req),
    });
  }

  @Delete(':id')
  @HttpCode(200)
  @UseGuards(StepUpGuard)
  @RequiresStepUp()
  @ApiOperation({
    summary: 'Delete a contract template (admin)',
    description:
      'Only succeeds for a template with no versions and no contract-type links. Versioned ' +
      'templates must be archived (status=inactive); templates referenced by a contract type ' +
      'return 409 and cannot be deleted.',
  })
  @ApiBody({ required: false, schema: { type: 'object', additionalProperties: false } })
  @ApiResponse({ status: 200, description: 'Contract template deleted.' })
  @ApiResponse({ status: 400, description: 'Invalid template ID or unexpected request body' })
  async delete(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body?: unknown
  ): Promise<{ deleted: boolean }> {
    this.assertDocumentsPermission(req);
    assertUuid(id);
    assertEmptyCommandBody(body);
    return this.service.delete(id, req.session, requestIp(req));
  }
}
