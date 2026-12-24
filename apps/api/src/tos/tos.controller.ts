import { privateLogId } from '@barghsa/shared/log-privacy';
import {
  Controller,
  Get,
  Post,
  HttpCode,
  HttpException,
  Query,
  Param,
  Body,
  Req,
  Logger,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiQuery, ApiResponse, ApiTags, ApiBody, ApiParam } from '@nestjs/swagger';

import { z } from 'zod';
import { ErrorCodes } from '@barghsa/shared/errors';
import { cursorPaginationSchema } from '@barghsa/shared/pagination';
import { TosService, type CurrentTosResponse } from './tos.service.js';
import { SessionAuthGuard } from '../session/session.guard.js';
import type { AuthenticatedRequest } from '../session/session.guard.js';

/** Zod schema for TOS acceptance request body. */
const AcceptTosSchema = z.strictObject({
  versionId: z.string().min(1).max(128),
});
const AcceptTosVersionBodySchema = z.strictObject({ versionId: z.uuid().optional() }).optional();

@ApiTags('Terms of Service')
@Controller('api/tos')
export class TosController {
  private readonly logger = new Logger(TosController.name);

  constructor(private readonly tosService: TosService) {}

  @Get('versions')
  @ApiOperation({ summary: 'List public metadata for published terms versions' })
  @ApiQuery({ name: 'before', required: false, type: String, format: 'uuid' })
  @ApiResponse({
    status: 200,
    schema: {
      type: 'object',
      required: ['versions', 'nextCursor'],
      properties: {
        versions: {
          type: 'array',
          maxItems: 20,
          items: {
            type: 'object',
            required: ['id', 'versionId', 'publishedAt'],
            properties: {
              id: { type: 'string', format: 'uuid' },
              versionId: { type: 'string' },
              publishedAt: { type: 'string', format: 'date-time' },
            },
          },
        },
        nextCursor: { type: 'string', format: 'uuid', nullable: true },
      },
    },
  })
  @ApiResponse({ status: 400, description: 'Invalid history cursor' })
  publishedHistory(@Query('before') before?: string) {
    const query = cursorPaginationSchema.safeParse({ cursor: before });
    if (!query.success)
      throw new HttpException(
        { statusCode: 400, error: ErrorCodes.VALIDATION_INPUT_INVALID.code },
        400
      );
    return this.tosService.publishedHistory(query.data.cursor);
  }

  /**
   * GET /api/tos/current
   *
   * Returns the current active Terms of Service version.
   * Public endpoint — no authentication required.
   * Supports Persian and English content via the `locale` query parameter.
   */
  @Get('current')
  @ApiOperation({ summary: 'Read current terms or a specific published version' })
  @ApiQuery({
    name: 'versionId',
    required: false,
    type: String,
    format: 'uuid',
    description:
      'Immutable published version UUID. Omit to read current terms. Drafts are never public.',
  })
  @ApiQuery({
    name: 'locale',
    required: false,
    enum: ['fa', 'en'],
    description: 'Content locale (default: fa)',
  })
  @ApiResponse({
    status: 200,
    description: 'Current TOS version',
    schema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Immutable UUID used to record acceptance' },
        content: { type: 'string', description: 'TOS content in the requested locale' },
        versionId: { type: 'string', description: 'Version identifier, e.g. "v1"' },
        updatedAt: { type: 'string', format: 'date-time' },
        publishedAt: { type: 'string', format: 'date-time' },
      },
    },
  })
  @ApiResponse({ status: 400, description: 'Invalid version UUID' })
  @ApiResponse({ status: 404, description: 'No matching published TOS version found' })
  async getCurrent(
    @Query('locale') locale?: string,
    @Query('versionId') versionId?: string
  ): Promise<CurrentTosResponse> {
    if (versionId !== undefined && !z.uuid().safeParse(versionId).success) {
      throw new HttpException(
        { statusCode: 400, error: ErrorCodes.VALIDATION_INPUT_INVALID.code },
        400
      );
    }
    const normalizedLocale = locale === 'en' ? 'en' : 'fa';
    return this.tosService.getCurrent(normalizedLocale, versionId);
  }

  @UseGuards(SessionAuthGuard)
  @Post('accept/:versionId')
  @HttpCode(200)
  @ApiOperation({ summary: 'Accept the current Terms of Service identified in the URL' })
  @ApiParam({ name: 'versionId', description: 'Immutable UUID of the displayed published version' })
  @ApiBody({
    required: false,
    schema: {
      type: 'object',
      properties: {
        versionId: { type: 'string', format: 'uuid', description: 'Optional legacy field' },
      },
      additionalProperties: false,
    },
  })
  @ApiResponse({ status: 200, description: 'TOS acceptance recorded.' })
  @ApiResponse({ status: 400, description: 'Invalid body or unavailable published version' })
  @ApiResponse({ status: 401, description: 'Unauthenticated' })
  @ApiResponse({ status: 403, description: 'CSRF validation failed' })
  acceptVersion(
    @Param('versionId') versionId: string,
    @Req() req: AuthenticatedRequest,
    @Body() body?: unknown
  ): Promise<{ message: string; acceptedVersionId: string }> {
    if (!AcceptTosVersionBodySchema.safeParse(body).success) {
      throw new HttpException(
        { statusCode: 400, error: ErrorCodes.VALIDATION_INPUT_INVALID.code },
        400
      );
    }
    // The URL remains authoritative for the version the user displayed.
    return this.accept({ versionId }, req);
  }

  /**
   * POST /api/tos/accept
   *
   * Records a TOS acceptance for the authenticated user.
   * Requires a valid session cookie.
   *
   * The user must accept the CURRENT active version of the TOS.
   * On success, the acceptance is recorded immutably and the user's
   * `last_accepted_tos_version` is updated.
   */
  @UseGuards(SessionAuthGuard)
  @Post('accept')
  @HttpCode(200)
  @ApiOperation({ summary: 'Accept the current Terms of Service' })
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        versionId: {
          type: 'string',
          minLength: 1,
          maxLength: 128,
          description: 'The UUID of the TOS version being accepted',
        },
      },
      required: ['versionId'],
      additionalProperties: false,
    },
  })
  @ApiResponse({
    status: 200,
    description: 'TOS acceptance recorded.',
    schema: {
      type: 'object',
      properties: {
        message: { type: 'string' },
      },
    },
  })
  @ApiResponse({ status: 400, description: 'Invalid version ID' })
  @ApiResponse({ status: 401, description: 'Unauthenticated' })
  async accept(
    @Body() rawBody: unknown,
    @Req() req: AuthenticatedRequest
  ): Promise<{ message: string; acceptedVersionId: string }> {
    const parsed = AcceptTosSchema.safeParse(rawBody);

    if (!parsed.success) {
      throw new HttpException(
        { statusCode: 400, error: ErrorCodes.VALIDATION_INPUT_INVALID.code },
        400
      );
    }

    const ip = req.ip ?? req.socket?.remoteAddress ?? 'unknown';
    const userAgent = req.headers['user-agent'];

    await this.tosService.recordAcceptance(req.session, parsed.data.versionId, ip, userAgent);

    this.logger.log(`TOS accepted by user ${privateLogId('actor', req.session.userId)}`);

    return {
      message: 'Terms of Service accepted successfully.',
      acceptedVersionId: parsed.data.versionId,
    };
  }
}
