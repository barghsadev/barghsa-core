import { ApiZodBody } from '../openapi/zod-body.decorator.js';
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
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBody, ApiOperation, ApiQuery, ApiResponse, ApiTags } from '@nestjs/swagger';
import { assertEmptyCommandBody } from '../common/empty-command-body.js';
import { z } from 'zod';
import { AdminGeographyService } from './admin-geography.service.js';
import { SessionAuthGuard } from '../session/session.guard.js';
import type { AuthenticatedRequest } from '../session/session.guard.js';
import { InputFieldException } from '../common/input-field.exception.js';

// ---------------------------------------------------------------------------
// Zod validation schemas
// ---------------------------------------------------------------------------

const nameFaRe = /^[\u0600-\u06FF\u200C\s]+$/;
const nameEnRe = /^[a-zA-Z\s]+$/;
const geographyId = z.guid();
const emptyQueryValue = (value: unknown) => (value === '' ? undefined : value);
const positiveQueryInteger = (max: number) =>
  z.preprocess(
    emptyQueryValue,
    z
      .string()
      .regex(/^[0-9]+$/)
      .transform(Number)
      .pipe(z.number().int().min(1).max(max))
      .optional()
  );
const geographyListQuery = z.object({
  search: z.string().max(512).optional(),
  status: z.preprocess(emptyQueryValue, z.enum(['active', 'inactive']).optional()),
  page: positiveQueryInteger(100_000),
  limit: positiveQueryInteger(100),
});

function parseGeographyListQuery(input: unknown) {
  const parsed = geographyListQuery.safeParse(input);
  if (!parsed.success) throw new InputFieldException([]);
  return parsed.data;
}

function requireGeographyIds(...ids: string[]) {
  if (ids.some((id) => !geographyId.safeParse(id).success)) throw new InputFieldException([]);
}

function rejectInvalidGeography(issues: readonly { path: PropertyKey[] }[]): never {
  const fields = ['nameFa', 'nameEn', 'status', 'cities'];
  throw new InputFieldException(
    issues.flatMap(({ path }) =>
      typeof path[0] === 'string' && fields.includes(path[0]) ? [path[0]] : []
    )
  );
}

export const CreateProvinceSchema = z.strictObject({
  nameFa: z
    .string()
    .trim()
    .min(1, { message: 'VALIDATION:INPUT:MISSING' })
    .max(100)
    .regex(nameFaRe, { message: 'VALIDATION:INVALID_PERSIAN_NAME' }),
  nameEn: z
    .string()
    .trim()
    .min(1, { message: 'VALIDATION:INPUT:MISSING' })
    .max(100)
    .regex(nameEnRe, { message: 'VALIDATION:INVALID_ENGLISH_NAME' }),
});

export const UpdateProvinceSchema = z.strictObject({
  nameFa: z
    .string()
    .trim()
    .min(1, { message: 'VALIDATION:INPUT:MISSING' })
    .max(100)
    .regex(nameFaRe, { message: 'VALIDATION:INVALID_PERSIAN_NAME' })
    .optional(),
  nameEn: z
    .string()
    .trim()
    .min(1, { message: 'VALIDATION:INPUT:MISSING' })
    .max(100)
    .regex(nameEnRe, { message: 'VALIDATION:INVALID_ENGLISH_NAME' })
    .optional(),
  status: z.enum(['active', 'inactive']).optional(),
});

export type CreateProvinceDto = z.infer<typeof CreateProvinceSchema>;
export type UpdateProvinceDto = z.infer<typeof UpdateProvinceSchema>;

// ---------------------------------------------------------------------------
// City Zod validation schemas
// ---------------------------------------------------------------------------

export const CreateCitySchema = z.strictObject({
  nameFa: z
    .string()
    .trim()
    .min(1, { message: 'VALIDATION:INPUT:MISSING' })
    .max(100)
    .regex(nameFaRe, { message: 'VALIDATION:INVALID_PERSIAN_NAME' }),
  nameEn: z
    .string()
    .trim()
    .min(1, { message: 'VALIDATION:INPUT:MISSING' })
    .max(100)
    .regex(nameEnRe, { message: 'VALIDATION:INVALID_ENGLISH_NAME' }),
});

export const UpdateCitySchema = z.strictObject({
  nameFa: z
    .string()
    .trim()
    .min(1, { message: 'VALIDATION:INPUT:MISSING' })
    .max(100)
    .regex(nameFaRe, { message: 'VALIDATION:INVALID_PERSIAN_NAME' })
    .optional(),
  nameEn: z
    .string()
    .trim()
    .min(1, { message: 'VALIDATION:INPUT:MISSING' })
    .max(100)
    .regex(nameEnRe, { message: 'VALIDATION:INVALID_ENGLISH_NAME' })
    .optional(),
  status: z.enum(['active', 'inactive']).optional(),
});

export type CreateCityDto = z.infer<typeof CreateCitySchema>;
export type UpdateCityDto = z.infer<typeof UpdateCitySchema>;

// ---------------------------------------------------------------------------
// Controller
// ---------------------------------------------------------------------------

const ImportCitiesSchema = z.object({ cities: z.array(CreateCitySchema).min(1).max(200) }).strict();

@ApiTags('Admin Geography')
@Controller('api/admin/geography')
@UseGuards(SessionAuthGuard)
export class AdminGeographyController {
  private readonly logger = new Logger(AdminGeographyController.name);

  constructor(private readonly adminGeographyService: AdminGeographyService) {}

  /**
   * GET /api/admin/geography/provinces
   *
   * List provinces with optional search, status filter, and pagination.
   * Requires admin (isAdmin) privileges.
   */
  @Get('provinces')
  @ApiOperation({ summary: 'List provinces (admin)' })
  @ApiQuery({
    name: 'search',
    required: false,
    description: 'Search in Persian/English name (max: 512 characters)',
  })
  @ApiQuery({ name: 'status', required: false, description: 'Filter by status (active/inactive)' })
  @ApiQuery({ name: 'page', required: false, description: 'Page number (default: 1, max: 100000)' })
  @ApiQuery({
    name: 'limit',
    required: false,
    description: 'Items per page (default: 20, max: 100)',
  })
  @ApiResponse({ status: 200, description: 'Paginated province list.' })
  @ApiResponse({ status: 403, description: 'Not admin.' })
  async listProvinces(
    @Req() req: AuthenticatedRequest,
    @Query('search') search?: string,
    @Query('status') status?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string
  ) {
    this.requireAdmin(req);
    return this.adminGeographyService.listProvinces(
      parseGeographyListQuery({ search, status, page, limit })
    );
  }

  /**
   * GET /api/admin/geography/provinces/:id
   *
   * Get a single province by ID.
   */
  @Get('provinces/:id')
  @ApiOperation({ summary: 'Get province by ID (admin)' })
  @ApiResponse({ status: 200, description: 'Province details.' })
  @ApiResponse({ status: 404, description: 'Province not found.' })
  async getProvince(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    this.requireAdmin(req);
    requireGeographyIds(id);
    const province = await this.adminGeographyService.getProvince(id);
    if (!province) {
      throw new HttpException(
        { statusCode: 404, error: 'GEOGRAPHY:PROVINCE_NOT_FOUND', message: 'Province not found' },
        404
      );
    }
    return province;
  }

  /**
   * POST /api/admin/geography/provinces
   *
   * Create a new province.
   */
  @Post('provinces')
  @HttpCode(201)
  @ApiOperation({ summary: 'Create province (admin)' })
  @ApiResponse({ status: 201, description: 'Province created.' })
  @ApiResponse({ status: 400, description: 'Validation error.' })
  @ApiResponse({ status: 409, description: 'Province already exists.' })
  @ApiZodBody(CreateProvinceSchema)
  async createProvince(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    this.requireAdmin(req);
    const parsed = CreateProvinceSchema.safeParse(body);
    if (!parsed.success) rejectInvalidGeography(parsed.error.issues);
    return this.adminGeographyService.createProvince(parsed.data, req.session, req.ip ?? 'unknown');
  }

  /**
   * PATCH /api/admin/geography/provinces/:id
   *
   * Update an existing province.
   */
  @Patch('provinces/:id')
  @ApiOperation({ summary: 'Update province (admin)' })
  @ApiResponse({ status: 200, description: 'Province updated.' })
  @ApiResponse({ status: 404, description: 'Province not found.' })
  @ApiResponse({ status: 409, description: 'Province name conflict.' })
  @ApiZodBody(UpdateProvinceSchema)
  async updateProvince(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: unknown
  ) {
    this.requireAdmin(req);
    requireGeographyIds(id);
    const parsed = UpdateProvinceSchema.safeParse(body);
    if (!parsed.success) rejectInvalidGeography(parsed.error.issues);
    const province = await this.adminGeographyService.updateProvince(
      id,
      parsed.data as UpdateProvinceDto,
      req.session,
      req.ip ?? 'unknown'
    );
    if (!province) {
      throw new HttpException(
        { statusCode: 404, error: 'GEOGRAPHY:PROVINCE_NOT_FOUND', message: 'Province not found' },
        404
      );
    }
    return province;
  }

  /**
   * DELETE /api/admin/geography/provinces/:id
   *
   * Soft-delete (set inactive) a province. Rejects if cities reference it.
   */
  @Delete('provinces/:id')
  @HttpCode(200)
  @ApiOperation({ summary: 'Delete (deactivate) province (admin)' })
  @ApiBody({ required: false, schema: { type: 'object', additionalProperties: false } })
  @ApiResponse({ status: 400, description: 'Invalid province ID or unexpected request body' })
  @ApiResponse({ status: 200, description: 'Province deactivated.' })
  @ApiResponse({ status: 404, description: 'Province not found.' })
  @ApiResponse({ status: 409, description: 'Province has cities.' })
  async deleteProvince(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body?: unknown
  ) {
    this.requireAdmin(req);
    requireGeographyIds(id);
    assertEmptyCommandBody(body);
    const deleted = await this.adminGeographyService.deleteProvince(
      id,
      req.session,
      req.ip ?? 'unknown'
    );
    if (!deleted) {
      throw new HttpException(
        { statusCode: 404, error: 'GEOGRAPHY:PROVINCE_NOT_FOUND', message: 'Province not found' },
        404
      );
    }
    return { success: true };
  }

  // ---------------------------------------------------------------------------
  // City endpoints
  // ---------------------------------------------------------------------------

  /**
   * GET /api/admin/geography/provinces/:provinceId/cities
   *
   * List cities for a province with optional search, status filter, and pagination.
   */
  @Get('provinces/:provinceId/cities')
  @ApiOperation({ summary: 'List cities for a province (admin)' })
  @ApiQuery({
    name: 'search',
    required: false,
    description: 'Search in Persian/English name (max: 512 characters)',
  })
  @ApiQuery({ name: 'status', required: false, description: 'Filter by status (active/inactive)' })
  @ApiQuery({ name: 'page', required: false, description: 'Page number (default: 1, max: 100000)' })
  @ApiQuery({
    name: 'limit',
    required: false,
    description: 'Items per page (default: 20, max: 100)',
  })
  @ApiResponse({ status: 200, description: 'Paginated city list.' })
  @ApiResponse({ status: 403, description: 'Not admin.' })
  async listCities(
    @Req() req: AuthenticatedRequest,
    @Param('provinceId') provinceId: string,
    @Query('search') search?: string,
    @Query('status') status?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string
  ) {
    this.requireAdmin(req);
    requireGeographyIds(provinceId);
    return this.adminGeographyService.listCities(
      provinceId,
      parseGeographyListQuery({ search, status, page, limit })
    );
  }

  /**
   * GET /api/admin/geography/provinces/:provinceId/cities/:id
   *
   * Get a single city by ID.
   */
  @Get('provinces/:provinceId/cities/:id')
  @ApiOperation({ summary: 'Get city by ID (admin)' })
  @ApiResponse({ status: 200, description: 'City details.' })
  @ApiResponse({ status: 404, description: 'City not found.' })
  async getCity(
    @Req() req: AuthenticatedRequest,
    @Param('provinceId') provinceId: string,
    @Param('id') id: string
  ) {
    this.requireAdmin(req);
    requireGeographyIds(provinceId, id);
    const city = await this.adminGeographyService.getCity(provinceId, id);
    if (!city) {
      throw new HttpException(
        { statusCode: 404, error: 'GEOGRAPHY:CITY_NOT_FOUND', message: 'City not found' },
        404
      );
    }
    return city;
  }

  /**
   * POST /api/admin/geography/provinces/:provinceId/cities
   *
   * Create a new city in a province.
   */
  @Post('provinces/:provinceId/cities/import')
  @HttpCode(201)
  @ApiOperation({ summary: 'Import cities atomically (admin)' })
  @ApiZodBody(ImportCitiesSchema)
  async importCities(
    @Req() req: AuthenticatedRequest,
    @Param('provinceId') provinceId: string,
    @Body() body: unknown
  ) {
    this.requireAdmin(req);
    requireGeographyIds(provinceId);
    const parsed = ImportCitiesSchema.safeParse(body);
    if (!parsed.success) rejectInvalidGeography(parsed.error.issues);
    return this.adminGeographyService.importCities(
      provinceId,
      parsed.data.cities,
      req.session,
      req.ip ?? 'unknown'
    );
  }

  @Post('provinces/:provinceId/cities')
  @HttpCode(201)
  @ApiOperation({ summary: 'Create city (admin)' })
  @ApiResponse({ status: 201, description: 'City created.' })
  @ApiResponse({ status: 400, description: 'Validation error.' })
  @ApiResponse({ status: 404, description: 'Parent province not found.' })
  @ApiResponse({ status: 409, description: 'City already exists.' })
  @ApiZodBody(CreateCitySchema)
  async createCity(
    @Req() req: AuthenticatedRequest,
    @Param('provinceId') provinceId: string,
    @Body() body: unknown
  ) {
    this.requireAdmin(req);
    requireGeographyIds(provinceId);
    const parsed = CreateCitySchema.safeParse(body);
    if (!parsed.success) rejectInvalidGeography(parsed.error.issues);
    return this.adminGeographyService.createCity(
      provinceId,
      parsed.data,
      req.session,
      req.ip ?? 'unknown'
    );
  }

  /**
   * PATCH /api/admin/geography/provinces/:provinceId/cities/:id
   *
   * Update an existing city.
   */
  @Patch('provinces/:provinceId/cities/:id')
  @ApiOperation({ summary: 'Update city (admin)' })
  @ApiResponse({ status: 200, description: 'City updated.' })
  @ApiResponse({ status: 404, description: 'City not found.' })
  @ApiResponse({ status: 409, description: 'City name conflict.' })
  @ApiZodBody(UpdateCitySchema)
  async updateCity(
    @Req() req: AuthenticatedRequest,
    @Param('provinceId') provinceId: string,
    @Param('id') id: string,
    @Body() body: unknown
  ) {
    this.requireAdmin(req);
    requireGeographyIds(provinceId, id);
    const parsed = UpdateCitySchema.safeParse(body);
    if (!parsed.success) rejectInvalidGeography(parsed.error.issues);
    const city = await this.adminGeographyService.updateCity(
      provinceId,
      id,
      parsed.data as UpdateCityDto,
      req.session,
      req.ip ?? 'unknown'
    );
    if (!city) {
      throw new HttpException(
        { statusCode: 404, error: 'GEOGRAPHY:CITY_NOT_FOUND', message: 'City not found' },
        404
      );
    }
    return city;
  }

  /**
   * DELETE /api/admin/geography/provinces/:provinceId/cities/:id
   *
   * Soft-delete (set inactive) a city.
   */
  @Delete('provinces/:provinceId/cities/:id')
  @HttpCode(200)
  @ApiOperation({ summary: 'Delete (deactivate) city (admin)' })
  @ApiBody({ required: false, schema: { type: 'object', additionalProperties: false } })
  @ApiResponse({
    status: 400,
    description: 'Invalid city or province ID, or unexpected request body',
  })
  @ApiResponse({ status: 200, description: 'City deactivated.' })
  @ApiResponse({ status: 404, description: 'City not found.' })
  async deleteCity(
    @Req() req: AuthenticatedRequest,
    @Param('provinceId') provinceId: string,
    @Param('id') id: string,
    @Body() body?: unknown
  ) {
    this.requireAdmin(req);
    requireGeographyIds(provinceId, id);
    assertEmptyCommandBody(body);
    const deleted = await this.adminGeographyService.deleteCity(
      provinceId,
      id,
      req.session,
      req.ip ?? 'unknown'
    );
    if (!deleted) {
      throw new HttpException(
        { statusCode: 404, error: 'GEOGRAPHY:CITY_NOT_FOUND', message: 'City not found' },
        404
      );
    }
    return { success: true };
  }

  // ---------------------------------------------------------------------------
  // Permission helper
  // ---------------------------------------------------------------------------

  private requireAdmin(req: AuthenticatedRequest): void {
    // The capability is resolved from current database roles.
    const isAdmin = hasStaffPermission(req, 'admin:geography:edit');
    if (!isAdmin) {
      throw new HttpException(
        { statusCode: 403, error: 'FORBIDDEN', message: 'Admin role required' },
        403
      );
    }
  }
}
