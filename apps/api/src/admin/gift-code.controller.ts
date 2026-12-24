import { hasStaffPermission } from '../session/staff-permissions.js';
import {
  Body,
  Delete,
  Controller,
  Get,
  HttpCode,
  HttpException,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBody,
  ApiOperation,
  ApiResponse,
  ApiTags,
  ApiQuery,
} from '@nestjs/swagger';
import { z } from 'zod';
import { ErrorCodes } from '@barghsa/shared/errors';
import {
  GIFT_CODE_DISCOUNT_TYPES,
  GIFT_CODE_ELIGIBILITY,
  GIFT_CODE_STATUSES,
  MAX_GIFT_PERCENT_BPS,
  MAX_GIFT_IRR,
  MAX_GIFT_USAGE_LIMIT,
  GIFT_CODE_CATEGORIES,
  normalizeGiftCode,
  type GiftCodeDto,
} from '@barghsa/shared/promotions';
import { SessionAuthGuard, type AuthenticatedRequest } from '../session/session.guard.js';
import { StepUpGuard, RequiresStepUp } from '../session/step-up.guard.js';
import { GiftCodeService, type GiftCodeListFilter } from './gift-code.service.js';
import { withStaffReadAuthority } from './staff-read-authority.js';
import { InputFieldException } from '../common/input-field.exception.js';
import { ApiZodBody } from '../openapi/zod-body.decorator.js';
import { assertEmptyCommandBody } from '../common/empty-command-body.js';

// ─── Validation schemas ────────────────────────────────────────────────────

const discountTypeSchema = z.enum(GIFT_CODE_DISCOUNT_TYPES);
const eligibilitySchema = z.enum(GIFT_CODE_ELIGIBILITY);
const statusSchema = z.enum(GIFT_CODE_STATUSES);
const irrSchema = z
  .string()
  .regex(/^\d{1,19}$/, 'Expected an integer IRR amount')
  .refine(
    (value) => value.length <= 19 && /^\d+$/.test(value) && BigInt(value) <= MAX_GIFT_IRR,
    'IRR amount exceeds the supported maximum'
  );
const positiveIrrSchema = irrSchema.refine(
  (value) => /^[1-9]\d*$/.test(value),
  'Expected a positive IRR amount'
);
const codeSchema = z
  .string()
  .trim()
  .min(1, 'code is required')
  .max(64, 'code must be 64 characters or fewer')
  .transform(normalizeGiftCode);
const profileIdSchema = z.string().uuid('Expected a UUID');
const categorySchema = z.enum(GIFT_CODE_CATEGORIES);
const limitSchema = z
  .union([z.number().int().positive().max(MAX_GIFT_USAGE_LIMIT), z.null()])
  .optional();
const dateSchema = z.string().datetime({ offset: true }).optional();

// Each eligible profile adds an individual write in the audited transaction.
const profileIdsSchema = z.array(profileIdSchema).max(1000);
const categoriesSchema = z.array(categorySchema).max(GIFT_CODE_CATEGORIES.length);

const CreateGiftCodeSchema = z
  .object({
    code: codeSchema,
    discountType: discountTypeSchema,
    discountValue: irrSchema,
    maxCapIrr: z.union([positiveIrrSchema, z.null()]).optional(),
    eligibility: eligibilitySchema.default('public'),
    profileIds: profileIdsSchema.default([]),
    totalLimit: limitSchema,
    perProfileLimit: limitSchema,
    validFrom: dateSchema,
    validUntil: z.union([z.string().datetime({ offset: true }), z.null()]).optional(),
    minOrderAmount: irrSchema.default('0'),
    categories: categoriesSchema.default([]),
    restoreOnCancel: z.boolean().default(true),
    restoreAfterPayment: z.boolean().default(false),
  })
  .strict()
  .refine(
    (data) =>
      data.discountType !== 'fixed_irr' || data.maxCapIrr === undefined || data.maxCapIrr === null,
    {
      path: ['maxCapIrr'],
      message: 'maxCapIrr must not be set for fixed_irr codes',
    }
  )
  .refine(
    (data) =>
      data.discountType !== 'percentage' ||
      (data.maxCapIrr !== undefined && data.maxCapIrr !== null),
    {
      path: ['maxCapIrr'],
      message: 'percentage codes require a positive maxCapIrr',
    }
  );

// NOTE: built independently (NOT .partial() of the create schema) —
// zod v4 forbids .partial() on refined object schemas, and the update
// contract must not inherit create defaults (a PATCH omitting
// `eligibility` must stay undefined, not default to 'public').
const UpdateGiftCodeSchema = z
  .object({
    code: codeSchema.optional(),
    discountType: discountTypeSchema.optional(),
    discountValue: irrSchema.optional(),
    maxCapIrr: z.union([positiveIrrSchema, z.null()]).optional(),
    eligibility: eligibilitySchema.optional(),
    profileIds: profileIdsSchema.optional(),
    totalLimit: limitSchema,
    perProfileLimit: limitSchema,
    validFrom: dateSchema,
    validUntil: z.union([z.string().datetime({ offset: true }), z.null()]).optional(),
    minOrderAmount: irrSchema.optional(),
    categories: categoriesSchema.optional(),
    restoreOnCancel: z.boolean().optional(),
    restoreAfterPayment: z.boolean().optional(),
  })
  .strict()
  .refine(
    (data) =>
      data.discountType !== 'fixed_irr' || data.maxCapIrr === undefined || data.maxCapIrr === null,
    {
      path: ['maxCapIrr'],
      message: 'maxCapIrr must not be set for fixed_irr codes',
    }
  );

const SetStatusSchema = z
  .object({
    status: statusSchema,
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

/** Validate a route @Param id as a UUID, surfacing 400 instead of a DB 500. */
function assertUuid(id: string, label = 'id'): void {
  const parsed = z.string().uuid('Expected a UUID').safeParse(id);
  if (!parsed.success) {
    httpError(ErrorCodes.VALIDATION_PARSE_ZOD.code, `Invalid ${label}: expected a UUID`, 400);
  }
}

function validationDetails(issues: z.ZodIssue[]): Array<{ path: string; message: string }> {
  return issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message }));
}

function giftFieldFailure(issues: z.ZodIssue[]): never {
  const editable = [
    'code',
    'discountType',
    'discountValue',
    'maxCapIrr',
    'eligibility',
    'profileIds',
    'totalLimit',
    'perProfileLimit',
    'validFrom',
    'validUntil',
    'minOrderAmount',
    'categories',
    'restoreOnCancel',
    'restoreAfterPayment',
  ];
  const fields = issues.map((issue) => String(issue.path[0] ?? ''));
  if (fields.length && fields.every((field) => editable.includes(field)))
    throw new InputFieldException(fields);
  httpError(ErrorCodes.VALIDATION_PARSE_ZOD.code, 'Invalid gift code request', 400);
}

/** Validate the optional list filters and return sanitized values. */
function assertListFilters(raw: {
  search?: string | undefined;
  status?: string | undefined;
  discountType?: string | undefined;
  eligibility?: string | undefined;
  expiry?: string | undefined;
  limit?: string | undefined;
  before?: string | undefined;
}): GiftCodeListFilter {
  const out: GiftCodeListFilter = {};
  if (raw.search !== undefined && raw.search !== '') {
    out.search = normalizeGiftCode(raw.search);
  }
  if (raw.status !== undefined) {
    const parsed = statusSchema.safeParse(raw.status);
    if (!parsed.success) {
      httpError(
        ErrorCodes.VALIDATION_PARSE_ZOD.code,
        `Invalid status: expected one of ${GIFT_CODE_STATUSES.join(', ')}`,
        400
      );
    }
    out.status = parsed.data;
  }
  if (raw.discountType !== undefined) {
    const parsed = discountTypeSchema.safeParse(raw.discountType);
    if (!parsed.success) {
      httpError(
        ErrorCodes.VALIDATION_PARSE_ZOD.code,
        `Invalid discountType: expected one of ${GIFT_CODE_DISCOUNT_TYPES.join(', ')}`,
        400
      );
    }
    out.discountType = parsed.data;
  }
  if (raw.eligibility !== undefined) {
    const parsed = eligibilitySchema.safeParse(raw.eligibility);
    if (!parsed.success)
      httpError(ErrorCodes.VALIDATION_PARSE_ZOD.code, 'Invalid eligibility', 400);
    out.eligibility = parsed.data;
  }
  if (raw.expiry !== undefined) {
    const parsed = z.enum(['expired', 'not_expired']).safeParse(raw.expiry);
    if (!parsed.success) httpError(ErrorCodes.VALIDATION_PARSE_ZOD.code, 'Invalid expiry', 400);
    out.expiry = parsed.data;
  }
  if (raw.limit !== undefined) {
    if (!/^[1-9]\d{0,2}$/.test(raw.limit) || Number(raw.limit) > 100)
      httpError(ErrorCodes.VALIDATION_PARSE_ZOD.code, 'Invalid limit', 400);
    out.limit = Number(raw.limit);
  }
  if (raw.before !== undefined) {
    if (!z.string().uuid().safeParse(raw.before).success)
      httpError(ErrorCodes.VALIDATION_PARSE_ZOD.code, 'Invalid before cursor', 400);
    out.before = raw.before;
  }
  return out;
}

/**
 * Admin endpoints for gift code management (S-09.12, T-09.12.03) — API
 * slice.
 *
 * Security posture (mirrors the S-09 admin controllers, e.g. the VAT
 * controller T-09.12.02):
 * - Every route requires an authenticated session with the
 *   `admin:promotions:edit` capability. Capabilities are read from current database roles. Centralized in one
 *   enforcement point per controller.
 * - All mutation endpoints additionally require recent step-up
 *   verification via `@RequiresStepUp()` (StepUpGuard) — gift codes
 *   carry financial value and are sensitive writes.
 *
 * The admin web UI includes cancellation restoration policy alongside
 * code settings, usage and status controls.
 */
@ApiTags('Admin · Gift Codes')
@ApiBearerAuth()
@UseGuards(SessionAuthGuard)
@Controller('api/admin/promotions/gift-codes')
export class GiftCodeController {
  constructor(private readonly service: GiftCodeService) {}

  /** Single enforcement point for the `admin:promotions:edit` capability. */
  private assertPromotionsPermission(req: AuthenticatedRequest): void {
    if (!hasStaffPermission(req, 'admin:promotions:edit')) {
      httpError(
        ErrorCodes.AUTHZ_FORBIDDEN.code,
        'Admin role required to manage gift codes',
        HttpStatus.FORBIDDEN
      );
    }
  }

  @Get()
  @ApiOperation({
    summary: 'List gift codes (admin)',
    description:
      'Newest first, with derived usage totals. Optional filters: ?search= (normalized ' +
      'substring on the code), ?status=active|inactive, ?discountType=fixed_irr|percentage, ' +
      '?eligibility=public|profile, ?expiry=expired|not_expired, ?limit=1..100, ' +
      '?before=<code UUID>. Results use newest-first keyset order.',
  })
  @ApiResponse({ status: 200, description: 'Gift codes with usage totals.' })
  @ApiQuery({ name: 'search', required: false })
  @ApiQuery({ name: 'status', required: false })
  @ApiQuery({ name: 'discountType', required: false })
  @ApiQuery({ name: 'eligibility', required: false })
  @ApiQuery({ name: 'expiry', required: false })
  @ApiQuery({ name: 'limit', required: false })
  @ApiQuery({ name: 'before', required: false })
  async list(
    @Req() req: AuthenticatedRequest,
    @Query('search') search?: string,
    @Query('status') status?: string,
    @Query('discountType') discountType?: string,
    @Query('eligibility') eligibility?: string,
    @Query('expiry') expiry?: string,
    @Query('limit') limit?: string,
    @Query('before') before?: string
  ): Promise<GiftCodeDto[]> {
    this.assertPromotionsPermission(req);
    const filters = assertListFilters({
      search,
      status,
      discountType,
      eligibility,
      expiry,
      limit,
      before,
    });
    return this.service.list(filters);
  }

  @Get('profiles')
  @ApiOperation({ summary: 'Search profile choices for gift-code eligibility' })
  @ApiQuery({ name: 'search', required: false, schema: { type: 'string', maxLength: 100 } })
  @ApiQuery({ name: 'ids', required: false, schema: { type: 'string', maxLength: 7400 } })
  async profileOptions(
    @Req() req: AuthenticatedRequest,
    @Query('search') search?: string,
    @Query('ids') ids?: string
  ) {
    this.assertPromotionsPermission(req);
    const parsed = z
      .object({
        search: z.string().trim().max(100).default(''),
        ids: z
          .string()
          .max(7400)
          .transform((value) => value.split(','))
          .pipe(z.array(profileIdSchema).min(1).max(200))
          .optional(),
      })
      .safeParse({ search, ids });
    if (!parsed.success)
      httpError(ErrorCodes.VALIDATION_PARSE_ZOD.code, 'Invalid profile search', 400);
    return withStaffReadAuthority(req.session, 'admin:promotions:edit', (client) =>
      this.service.profileOptions(parsed.data.search, parsed.data.ids, client)
    );
  }

  @Get(':id/stats')
  @ApiOperation({
    summary: 'Gift code usage statistics (admin)',
    description:
      'Per-profile breakdown and the 25 most recent redemptions, plus the code itself ' +
      'with aggregate usage totals.',
  })
  @ApiResponse({ status: 200, description: 'Usage statistics.' })
  async stats(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string
  ): Promise<ReturnType<GiftCodeService['stats']>> {
    this.assertPromotionsPermission(req);
    assertUuid(id);
    return this.service.stats(id);
  }

  @Post()
  @HttpCode(201)
  @UseGuards(StepUpGuard)
  @RequiresStepUp()
  @ApiOperation({
    summary: 'Create a gift code (admin)',
    description:
      'Code is normalized (trim + uppercase) and must be unique case-insensitively. ' +
      `fixed_irr: discountValue = IRR amount, no cap. percentage: discountValue = basis ` +
      `points (1..${MAX_GIFT_PERCENT_BPS}, 2500 = 25%) and maxCapIrr is REQUIRED. ` +
      'Categories accept service scopes and product keys; empty = all. Product keys discount matching lines only.',
  })
  @ApiResponse({ status: 201, description: 'Gift code created.' })
  @ApiZodBody(CreateGiftCodeSchema)
  async create(
    @Req() req: AuthenticatedRequest,
    @Body() body: z.input<typeof CreateGiftCodeSchema>
  ): Promise<GiftCodeDto> {
    this.assertPromotionsPermission(req);
    const parsed = CreateGiftCodeSchema.safeParse(body);
    if (!parsed.success) giftFieldFailure(parsed.error.issues);
    return this.service.create({
      code: parsed.data.code,
      discountType: parsed.data.discountType,
      discountValue: parsed.data.discountValue,
      maxCapIrr: parsed.data.maxCapIrr ?? null,
      eligibility: parsed.data.eligibility,
      profileIds: parsed.data.profileIds,
      totalLimit: parsed.data.totalLimit ?? null,
      perProfileLimit: parsed.data.perProfileLimit ?? null,
      ...(parsed.data.validFrom !== undefined ? { validFrom: parsed.data.validFrom } : {}),
      validUntil: parsed.data.validUntil ?? null,
      minOrderAmount: parsed.data.minOrderAmount,
      categories: parsed.data.categories,
      restoreOnCancel: parsed.data.restoreOnCancel,
      restoreAfterPayment: parsed.data.restoreAfterPayment,
      actor: req.session,
      ip: requestIp(req),
    });
  }

  @Delete(':id')
  @HttpCode(200)
  @UseGuards(StepUpGuard)
  @RequiresStepUp()
  @ApiOperation({ summary: 'Deactivate a gift code without active redemptions; retain its ledger' })
  @ApiBody({ required: false, schema: { type: 'object', additionalProperties: false } })
  @ApiResponse({ status: 200, description: 'Gift code inactive.' })
  @ApiResponse({ status: 400, description: 'Invalid gift code ID or unexpected request body' })
  @ApiResponse({ status: 409, description: 'Active redemptions prevent archival.' })
  async archive(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body?: unknown
  ): Promise<GiftCodeDto> {
    this.assertPromotionsPermission(req);
    assertUuid(id);
    assertEmptyCommandBody(body);
    return this.service.archive(id, req.session, requestIp(req));
  }

  @Patch(':id')
  @HttpCode(200)
  @UseGuards(StepUpGuard)
  @RequiresStepUp()
  @ApiOperation({
    summary: 'Update a gift code (admin)',
    description:
      'Only provided fields change. Changing the code re-normalizes and re-checks ' +
      'case-insensitive uniqueness. For profile-restricted codes, profileIds is ' +
      'REPLACED when provided; switching eligibility to public clears scopes.',
  })
  @ApiResponse({ status: 200, description: 'Gift code updated.' })
  @ApiZodBody(UpdateGiftCodeSchema, { required: false })
  async update(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body?: unknown
  ): Promise<GiftCodeDto> {
    this.assertPromotionsPermission(req);
    assertUuid(id);
    const parsed = UpdateGiftCodeSchema.safeParse(body === undefined ? {} : body);
    if (!parsed.success) giftFieldFailure(parsed.error.issues);
    const data = parsed.data;
    return this.service.update(id, {
      ...(data.code !== undefined ? { code: data.code } : {}),
      ...(data.discountType !== undefined ? { discountType: data.discountType } : {}),
      ...(data.discountValue !== undefined ? { discountValue: data.discountValue } : {}),
      ...(data.maxCapIrr !== undefined ? { maxCapIrr: data.maxCapIrr } : {}),
      ...(data.eligibility !== undefined ? { eligibility: data.eligibility } : {}),
      ...(data.profileIds !== undefined ? { profileIds: data.profileIds } : {}),
      ...(data.totalLimit !== undefined ? { totalLimit: data.totalLimit } : {}),
      ...(data.perProfileLimit !== undefined ? { perProfileLimit: data.perProfileLimit } : {}),
      ...(data.validFrom !== undefined ? { validFrom: data.validFrom } : {}),
      ...(data.validUntil !== undefined ? { validUntil: data.validUntil } : {}),
      ...(data.minOrderAmount !== undefined ? { minOrderAmount: data.minOrderAmount } : {}),
      ...(data.categories !== undefined ? { categories: data.categories } : {}),
      ...(data.restoreOnCancel !== undefined ? { restoreOnCancel: data.restoreOnCancel } : {}),
      ...(data.restoreAfterPayment !== undefined
        ? { restoreAfterPayment: data.restoreAfterPayment }
        : {}),
      actor: req.session,
      ip: requestIp(req),
    });
  }

  @Post(':id/toggle')
  @HttpCode(200)
  @UseGuards(StepUpGuard)
  @RequiresStepUp()
  @ApiOperation({
    summary: 'Set gift code status (admin)',
    description:
      'active | inactive. Only active codes can be redeemed. Setting the same status is ' +
      'a no-op (no audit).',
  })
  @ApiResponse({ status: 200, description: 'Gift code status updated.' })
  @ApiZodBody(SetStatusSchema)
  async setStatus(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: z.infer<typeof SetStatusSchema>
  ): Promise<GiftCodeDto> {
    this.assertPromotionsPermission(req);
    assertUuid(id);
    const parsed = SetStatusSchema.safeParse(body);
    if (!parsed.success) {
      httpError(
        ErrorCodes.VALIDATION_PARSE_ZOD.code,
        'Invalid status payload',
        400,
        validationDetails(parsed.error.issues)
      );
    }
    return this.service.setStatus(id, parsed.data.status, req.session, requestIp(req));
  }
}
