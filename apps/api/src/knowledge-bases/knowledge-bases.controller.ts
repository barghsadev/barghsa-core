import { rejectContentFields } from '../admin/content-input-fields.js';
import { recheckStaffAuthorityAfter } from '../admin/staff-read-authority.js';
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
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { ErrorCodes } from '@barghsa/shared/errors';
import { ApiZodBody } from '../openapi/zod-body.decorator.js';
import { ApiEmptyCommandBody, assertEmptyCommandBody } from '../common/empty-command-body.js';
import { SessionAuthGuard, type AuthenticatedRequest } from '../session/session.guard.js';
import { StepUpGuard, RequiresStepUp } from '../session/step-up.guard.js';
import {
  KnowledgeBasesService,
  type KbDto,
  type KbDetailDto,
  type KbDocumentDto,
  type KbGroupDto,
  type KbGroupDetailDto,
  type KbQueryResult,
} from './knowledge-bases.service.js';

// ─── Validation schemas ────────────────────────────────────────────────────

const titleSchema = z.string().trim().min(1, 'Title is required').max(120);
const descriptionSchema = z.string().max(2000).default('');
const audienceSchema = z.enum(['admin', 'staff', 'customer', 'public']);
const sourceTypeSchema = z.enum(['document', 'url', 'api']);
const sourceConfigSchema = z
  .object({
    urls: z.array(z.string().url().startsWith('https://').max(2048)).max(20).optional(),
    apiUrl: z.string().url().startsWith('https://').max(2048).optional(),
  })
  .strict();
const chunkingStrategySchema = z
  .object({
    size: z.number().int().min(100).max(4000),
    overlap: z.number().int().min(0).max(1000),
  })
  .strict()
  .refine((value) => value.overlap < value.size);
const embeddingModelSchema = z.string().trim().min(1).max(120).nullable();

function rejectKnowledgeFields(issues: readonly z.ZodIssue[], sourceRequired = false): never {
  const aliases: Record<string, string> = {
    title: 'title',
    description: 'description',
    audience: 'audience',
    sourceType: 'sourceType',
    'sourceConfig.urls': 'sourceUrl',
    'sourceConfig.apiUrl': 'sourceUrl',
    'chunkingStrategy.size': 'chunkSize',
    'chunkingStrategy.overlap': 'chunkOverlap',
    chunkingStrategy: 'chunkOverlap',
    vectorEmbeddingModel: 'vectorEmbeddingModel',
  };
  rejectContentFields(
    issues.map((issue) => {
      const path = issue.path.join('.');
      const field = Object.hasOwn(aliases, path)
        ? aliases[path]
        : /^sourceConfig\.urls\.\d+$/.test(path) || (sourceRequired && !path)
          ? 'sourceUrl'
          : undefined;
      return { path: field ? [field] : [] };
    }),
    Object.values(aliases)
  );
}

export const CreateKnowledgeBaseSchema = z
  .object({
    title: titleSchema,
    description: descriptionSchema.optional(),
    audience: audienceSchema.default('admin'),
    sourceType: sourceTypeSchema.default('document'),
    sourceConfig: sourceConfigSchema.default({}),
    chunkingStrategy: chunkingStrategySchema.default({ size: 800, overlap: 100 }),
    vectorEmbeddingModel: embeddingModelSchema.default(null),
  })
  .strict()
  .refine(
    (value) =>
      value.sourceType === 'document' ||
      (value.sourceType === 'url' && Boolean(value.sourceConfig.urls?.length)) ||
      (value.sourceType === 'api' && Boolean(value.sourceConfig.apiUrl)),
    'A source address is required'
  );

export const UpdateKnowledgeBaseSchema = z
  .object({
    title: titleSchema.optional(),
    description: z.string().max(2000).optional(),
    audience: audienceSchema.optional(),
    sourceType: sourceTypeSchema.optional(),
    sourceConfig: sourceConfigSchema.optional(),
    chunkingStrategy: chunkingStrategySchema.optional(),
    vectorEmbeddingModel: embeddingModelSchema.optional(),
    isEnabled: z.boolean().optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, 'At least one field must be provided');

export const AttachDocumentSchema = z
  .object({
    storageKey: z
      .string()
      .min(1, 'storageKey is required')
      .max(500)
      .refine((key) => key.trim().length > 0),
  })
  .strict();

export const CreateKbGroupSchema = z
  .object({
    title: titleSchema,
    description: descriptionSchema.optional(),
  })
  .strict();

export const UpdateKbGroupSchema = z
  .object({
    title: titleSchema.optional(),
    description: z.string().max(2000).optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, 'At least one field must be provided');

export const AddGroupMemberSchema = z
  .object({
    kbId: z.string().uuid(),
  })
  .strict();

export const QueryKnowledgeBaseSchema = z
  .object({
    query: z.string().trim().min(1).max(500),
    limit: z.number().int().min(1).max(20).default(5),
  })
  .strict();

function httpError(code: string, message: string, statusCode = 400): never {
  throw new HttpException({ statusCode, error: code, message }, statusCode);
}

function requestIp(req: AuthenticatedRequest): string {
  return req.ip ?? req.socket?.remoteAddress ?? 'unknown';
}

/**
 * Admin endpoints for knowledge base management (S-09.11, T-09.11.02).
 *
 * Security posture (mirrors the ai-models controller T-09.11.01):
 * - Every route requires an authenticated session with the `admin:ai:kb`
 *   capability. Capabilities are read from current database roles. Centralized in one enforcement point.
 * - All mutation endpoints additionally require recent step-up verification
 *   via `@RequiresStepUp()` (StepUpGuard).
 * - Documents are attached by storage key referencing the shared document
 *   system; the service validates the record exists and is not removed.
 */
@ApiTags('Admin · Knowledge Bases')
@ApiBearerAuth()
@UseGuards(SessionAuthGuard)
@Controller('api/admin/knowledge-bases')
export class KnowledgeBasesController {
  constructor(private readonly service: KnowledgeBasesService) {}

  /** Single enforcement point for the `admin:ai:kb` capability. */
  private assertKbPermission(req: AuthenticatedRequest): void {
    if (!hasStaffPermission(req, 'admin:ai:kb')) {
      httpError(
        ErrorCodes.AUTHZ_FORBIDDEN.code,
        'Admin role required to manage knowledge bases',
        HttpStatus.FORBIDDEN
      );
    }
  }

  @Get()
  @ApiOperation({ summary: 'List knowledge bases (admin)' })
  @ApiResponse({ status: 200, description: 'All KBs, newest first, with document + group counts.' })
  async list(@Req() req: AuthenticatedRequest): Promise<KbDto[]> {
    this.assertKbPermission(req);
    return recheckStaffAuthorityAfter(req.session, 'admin:ai:kb', () => this.service.listKbs());
  }

  @Get('documents/available')
  @ApiOperation({
    summary: 'List my completed uploads for knowledge-base attachment',
    description:
      'Returns up to 100 newest owned uploads matching the optional file-name search. Incomplete and deletion-pending uploads are excluded.',
  })
  async availableDocuments(@Req() req: AuthenticatedRequest, @Query('search') raw: unknown) {
    this.assertKbPermission(req);
    const parsed = z.string().trim().max(200).optional().safeParse(raw);
    if (!parsed.success) httpError(ErrorCodes.VALIDATION_PARSE_ZOD.code, 'Invalid document search');
    return recheckStaffAuthorityAfter(req.session, 'admin:ai:kb', () =>
      this.service.availableDocuments(req.session.userId, parsed.data ?? '')
    );
  }

  @Post(':id/query')
  @HttpCode(200)
  @ApiOperation({ summary: 'Test passage retrieval for a knowledge base' })
  @ApiZodBody(QueryKnowledgeBaseSchema)
  async query(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: z.input<typeof QueryKnowledgeBaseSchema>
  ): Promise<KbQueryResult[]> {
    this.assertKbPermission(req);
    const parsed = QueryKnowledgeBaseSchema.safeParse(body);
    if (!parsed.success) rejectContentFields(parsed.error.issues, ['query']);
    return recheckStaffAuthorityAfter(req.session, 'admin:ai:kb', () =>
      this.service.queryKb(id, parsed.data.query, parsed.data.limit)
    );
  }

  @ApiEmptyCommandBody()
  @Post(':id/reprocess')
  @HttpCode(200)
  @UseGuards(StepUpGuard)
  @RequiresStepUp()
  @ApiOperation({ summary: 'Reprocess a knowledge base after a source or provider failure' })
  async reprocess(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body?: unknown
  ): Promise<KbDto> {
    this.assertKbPermission(req);
    assertEmptyCommandBody(body);
    return this.service.reprocessKb(id, req.session.userId, requestIp(req), req.session);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a single knowledge base (admin)' })
  @ApiResponse({ status: 200, description: 'The KB with its documents and group memberships.' })
  async get(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: string
  ): Promise<KbDetailDto> {
    this.assertKbPermission(req);
    return recheckStaffAuthorityAfter(req.session, 'admin:ai:kb', () => this.service.getKb(id));
  }

  @Post()
  @HttpCode(201)
  @UseGuards(StepUpGuard)
  @RequiresStepUp()
  @ApiOperation({ summary: 'Create a knowledge base (admin)' })
  @ApiResponse({ status: 201, description: 'Knowledge base created.' })
  @ApiZodBody(CreateKnowledgeBaseSchema)
  async create(
    @Req() req: AuthenticatedRequest,
    @Body() body: z.input<typeof CreateKnowledgeBaseSchema>
  ): Promise<KbDto> {
    this.assertKbPermission(req);
    const parsed = CreateKnowledgeBaseSchema.safeParse(body);
    if (!parsed.success) {
      rejectKnowledgeFields(parsed.error.issues, true);
    }
    return this.service.createKb({
      title: parsed.data.title,
      description: parsed.data.description ?? '',
      audience: parsed.data.audience,
      sourceType: parsed.data.sourceType,
      sourceConfig: parsed.data.sourceConfig,
      chunkingStrategy: parsed.data.chunkingStrategy,
      vectorEmbeddingModel: parsed.data.vectorEmbeddingModel,
      actorUserId: req.session.userId,
      session: req.session,
      ip: requestIp(req),
    });
  }

  @Put(':id')
  @HttpCode(200)
  @UseGuards(StepUpGuard)
  @RequiresStepUp()
  @ApiOperation({ summary: 'Update a knowledge base (admin)' })
  @ApiResponse({ status: 200, description: 'Knowledge base updated.' })
  @ApiZodBody(UpdateKnowledgeBaseSchema)
  async update(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: z.infer<typeof UpdateKnowledgeBaseSchema>
  ): Promise<KbDto> {
    this.assertKbPermission(req);
    const parsed = UpdateKnowledgeBaseSchema.safeParse(body);
    if (!parsed.success) {
      rejectKnowledgeFields(parsed.error.issues);
    }
    return this.service.updateKb(id, {
      ...(parsed.data.title !== undefined ? { title: parsed.data.title } : {}),
      ...(parsed.data.description !== undefined ? { description: parsed.data.description } : {}),
      ...(parsed.data.audience !== undefined ? { audience: parsed.data.audience } : {}),
      ...(parsed.data.sourceType !== undefined ? { sourceType: parsed.data.sourceType } : {}),
      ...(parsed.data.sourceConfig !== undefined ? { sourceConfig: parsed.data.sourceConfig } : {}),
      ...(parsed.data.chunkingStrategy !== undefined
        ? { chunkingStrategy: parsed.data.chunkingStrategy }
        : {}),
      ...(parsed.data.vectorEmbeddingModel !== undefined
        ? { vectorEmbeddingModel: parsed.data.vectorEmbeddingModel }
        : {}),
      ...(parsed.data.isEnabled !== undefined ? { isEnabled: parsed.data.isEnabled } : {}),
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
  @ApiOperation({ summary: 'Delete a knowledge base (admin)' })
  @ApiResponse({ status: 204, description: 'Knowledge base deleted (links cascaded).' })
  async remove(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body?: unknown
  ): Promise<void> {
    this.assertKbPermission(req);
    assertEmptyCommandBody(body);
    return this.service.removeKb(id, req.session.userId, requestIp(req), req.session);
  }

  @Post(':id/documents')
  @HttpCode(200)
  @UseGuards(StepUpGuard)
  @RequiresStepUp()
  @ApiOperation({
    summary: 'Attach a document to a knowledge base (admin)',
    description:
      'Links an existing storage record (from the shared document system) ' +
      'to the KB by key. The file metadata is snapshotted and the chunk/embed ' +
      'pipeline starts at `pending`. Attaching an already-attached key is a no-op.',
  })
  @ApiResponse({ status: 200, description: 'The document link.' })
  @ApiZodBody(AttachDocumentSchema)
  async attachDocument(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: z.infer<typeof AttachDocumentSchema>
  ): Promise<KbDocumentDto> {
    this.assertKbPermission(req);
    const parsed = AttachDocumentSchema.safeParse(body);
    if (!parsed.success) {
      rejectContentFields(parsed.error.issues, ['storageKey']);
    }
    return this.service.attachDocument({
      kbId: id,
      storageKey: parsed.data.storageKey,
      actorUserId: req.session.userId,
      session: req.session,
      ip: requestIp(req),
    });
  }

  @ApiEmptyCommandBody()
  @Delete(':id/documents/:documentId')
  @HttpCode(204)
  @UseGuards(StepUpGuard)
  @RequiresStepUp()
  @ApiOperation({
    summary: 'Detach a document from a knowledge base (admin)',
    description:
      'Removes the KB↔document link by link id. The underlying storage ' +
      'record is retained. The link id is used instead of the storage key ' +
      'because storage keys contain path separators.',
  })
  @ApiResponse({ status: 204, description: 'Document detached.' })
  async detachDocument(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('documentId', new ParseUUIDPipe()) documentId: string,
    @Body() body?: unknown
  ): Promise<void> {
    this.assertKbPermission(req);
    assertEmptyCommandBody(body);
    return this.service.detachDocument(
      id,
      documentId,
      req.session.userId,
      requestIp(req),
      req.session
    );
  }
}

/**
 * Admin endpoints for KB group management (S-09-11, T-09.11.02).
 * Same permission + step-up posture as {@link KnowledgeBasesController}.
 */
@ApiTags('Admin · KB Groups')
@ApiBearerAuth()
@UseGuards(SessionAuthGuard)
@Controller('api/admin/kb-groups')
export class KbGroupsController {
  constructor(private readonly service: KnowledgeBasesService) {}

  private assertKbPermission(req: AuthenticatedRequest): void {
    if (!hasStaffPermission(req, 'admin:ai:kb')) {
      httpError(
        ErrorCodes.AUTHZ_FORBIDDEN.code,
        'Admin role required to manage KB groups',
        HttpStatus.FORBIDDEN
      );
    }
  }

  @Get()
  @ApiOperation({ summary: 'List KB groups (admin)' })
  @ApiResponse({ status: 200, description: 'All groups, newest first, with member counts.' })
  async list(@Req() req: AuthenticatedRequest): Promise<KbGroupDto[]> {
    this.assertKbPermission(req);
    return recheckStaffAuthorityAfter(req.session, 'admin:ai:kb', () => this.service.listGroups());
  }

  @Post(':id/query')
  @HttpCode(200)
  @ApiOperation({ summary: 'Test passage retrieval across a KB group' })
  @ApiZodBody(QueryKnowledgeBaseSchema)
  async query(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: z.input<typeof QueryKnowledgeBaseSchema>
  ): Promise<KbQueryResult[]> {
    this.assertKbPermission(req);
    const parsed = QueryKnowledgeBaseSchema.safeParse(body);
    if (!parsed.success) rejectContentFields(parsed.error.issues, ['query']);
    return recheckStaffAuthorityAfter(req.session, 'admin:ai:kb', () =>
      this.service.queryGroup(id, parsed.data.query, parsed.data.limit)
    );
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a single KB group (admin)' })
  @ApiResponse({ status: 200, description: 'The group with its member KBs.' })
  async get(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: string
  ): Promise<KbGroupDetailDto> {
    this.assertKbPermission(req);
    return recheckStaffAuthorityAfter(req.session, 'admin:ai:kb', () => this.service.getGroup(id));
  }

  @Post()
  @HttpCode(201)
  @UseGuards(StepUpGuard)
  @RequiresStepUp()
  @ApiOperation({ summary: 'Create a KB group (admin)' })
  @ApiResponse({ status: 201, description: 'KB group created.' })
  @ApiZodBody(CreateKbGroupSchema)
  async create(
    @Req() req: AuthenticatedRequest,
    @Body() body: z.infer<typeof CreateKbGroupSchema>
  ): Promise<KbGroupDto> {
    this.assertKbPermission(req);
    const parsed = CreateKbGroupSchema.safeParse(body);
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
  @ApiOperation({ summary: 'Update a KB group (admin)' })
  @ApiResponse({ status: 200, description: 'KB group updated.' })
  @ApiZodBody(UpdateKbGroupSchema)
  async update(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: z.infer<typeof UpdateKbGroupSchema>
  ): Promise<KbGroupDto> {
    this.assertKbPermission(req);
    const parsed = UpdateKbGroupSchema.safeParse(body);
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
  @ApiOperation({ summary: 'Delete a KB group (admin)' })
  @ApiResponse({ status: 204, description: 'KB group deleted (memberships cascaded).' })
  async remove(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body?: unknown
  ): Promise<void> {
    this.assertKbPermission(req);
    assertEmptyCommandBody(body);
    return this.service.removeGroup(id, req.session.userId, requestIp(req), req.session);
  }

  @Post(':id/members')
  @HttpCode(204)
  @UseGuards(StepUpGuard)
  @RequiresStepUp()
  @ApiOperation({
    summary: 'Link a knowledge base into a KB group (admin)',
    description: 'Both the group and the KB must exist. Idempotent.',
  })
  @ApiResponse({ status: 204, description: 'KB linked into group.' })
  @ApiZodBody(AddGroupMemberSchema)
  async addMember(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: z.infer<typeof AddGroupMemberSchema>
  ): Promise<void> {
    this.assertKbPermission(req);
    const parsed = AddGroupMemberSchema.safeParse(body);
    if (!parsed.success) {
      rejectContentFields(parsed.error.issues, ['kbId']);
    }
    return this.service.addGroupMember({
      groupId: id,
      kbId: parsed.data.kbId,
      actorUserId: req.session.userId,
      session: req.session,
      ip: requestIp(req),
    });
  }

  @ApiEmptyCommandBody()
  @Delete(':id/members/:kbId')
  @HttpCode(204)
  @UseGuards(StepUpGuard)
  @RequiresStepUp()
  @ApiOperation({ summary: 'Remove a KB from a KB group (admin)' })
  @ApiResponse({ status: 204, description: 'KB removed from group.' })
  async removeMember(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('kbId', new ParseUUIDPipe()) kbId: string,
    @Body() body?: unknown
  ): Promise<void> {
    this.assertKbPermission(req);
    assertEmptyCommandBody(body);
    return this.service.removeGroupMember(
      id,
      kbId,
      req.session.userId,
      requestIp(req),
      req.session
    );
  }
}
