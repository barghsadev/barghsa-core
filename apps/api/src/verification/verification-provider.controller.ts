import { privateLogId } from '@barghsa/shared/log-privacy';
import { hasStaffPermission } from '../session/staff-permissions.js';
import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpException,
  Logger,
  Param,
  Post,
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBody, ApiOperation, ApiParam, ApiResponse, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { ErrorCodes } from '@barghsa/shared/errors';
import { VerificationErrorCodes } from '@barghsa/shared/verification';
import { VerificationProviderService } from './verification-provider.service.js';
import { SessionAuthGuard } from '../session/session.guard.js';
import type { AuthenticatedRequest } from '../session/session.guard.js';
import { RequiresStepUp, StepUpGuard } from '../session/step-up.guard.js';
import { assertEmptyCommandBody } from '../common/empty-command-body.js';

/**
 * Zod schema for the provider config update request body.
 */
const SetProviderConfigSchema = z.strictObject({
  providerId: z.string().min(1).max(128),
  settings: z
    .record(z.string().min(1).max(128), z.string().max(8192))
    .refine((values) => Object.keys(values).length <= 64),
  enabled: z.boolean(),
});

/**
 * Zod schema for the verification request body.
 */
const maxProviderInputFields = 64;
const maxProviderInputBytes = 16 * 1024;

// The adapter owns the values (including nested JSON). Bound its input before
// resolving a provider or touching encrypted settings, and keep errors generic.
const RunVerificationSchema = z.strictObject({
  providerId: z.string().min(1).max(128),
  input: z.record(z.string().min(1).max(128), z.unknown()).refine((data) => {
    if (Object.keys(data).length > maxProviderInputFields) return false;
    try {
      return Buffer.byteLength(JSON.stringify(data), 'utf8') <= maxProviderInputBytes;
    } catch {
      return false;
    }
  }),
});

@ApiTags('Verification')
@Controller('api/admin/verification')
@UseGuards(SessionAuthGuard)
export class VerificationProviderController {
  private readonly logger = new Logger(VerificationProviderController.name);

  constructor(private readonly verificationProviderService: VerificationProviderService) {}

  /**
   * GET /api/admin/verification/providers
   *
   * List all registered verification providers with their status.
   */
  @Get('providers')
  @ApiOperation({ summary: 'List registered verification providers' })
  @ApiResponse({ status: 200, description: 'List of providers with status.' })
  @ApiResponse({ status: 403, description: 'Admin role required' })
  listProviders(@Req() req: AuthenticatedRequest) {
    const isAdmin = hasStaffPermission(req, 'admin:config:read');
    if (!isAdmin) {
      throw new HttpException(
        { statusCode: 403, error: ErrorCodes.AUTHZ_FORBIDDEN.code, message: 'Admin role required' },
        403
      );
    }
    return this.verificationProviderService.listProviders();
  }

  /**
   * GET /api/admin/verification/providers/:providerId/config
   *
   * Get the configuration for a specific provider.
   */
  @Get('providers/:providerId/config')
  @ApiOperation({ summary: 'Get verification provider configuration' })
  @ApiParam({ name: 'providerId', description: 'Provider identifier (e.g. stub, national_id)' })
  @ApiResponse({
    status: 200,
    description: 'Provider configuration status. Setting names and values are write-only.',
    schema: {
      type: 'object',
      required: ['providerId', 'displayName', 'config'],
      properties: {
        providerId: { type: 'string' },
        displayName: { type: 'string' },
        config: {
          type: 'object',
          required: ['providerId', 'enabled', 'settingsConfigured'],
          properties: {
            providerId: { type: 'string' },
            enabled: { type: 'boolean' },
            settingsConfigured: { type: 'boolean' },
          },
        },
      },
    },
  })
  @ApiResponse({ status: 403, description: 'Admin role required' })
  @ApiResponse({ status: 404, description: 'Provider not found' })
  async getProviderConfig(
    @Param('providerId') providerId: string,
    @Req() req: AuthenticatedRequest
  ) {
    const isAdmin = hasStaffPermission(req, 'admin:config:read');
    if (!isAdmin) {
      throw new HttpException(
        { statusCode: 403, error: ErrorCodes.AUTHZ_FORBIDDEN.code, message: 'Admin role required' },
        403
      );
    }

    const adapter = this.verificationProviderService.getAdapter(providerId);
    if (!adapter) {
      throw new HttpException(
        {
          statusCode: 404,
          error: VerificationErrorCodes.PROVIDER_NOT_FOUND,
          message: 'Provider not found',
        },
        404
      );
    }

    return {
      providerId,
      displayName: adapter.displayName,
      config: await this.verificationProviderService.getProviderConfigStatus(providerId),
    };
  }

  /**
   * PUT /api/admin/verification/providers/:providerId/config
   *
   * Update the configuration for a verification provider.
   */
  @Put('providers/:providerId/config')
  @HttpCode(200)
  @UseGuards(StepUpGuard)
  @RequiresStepUp()
  @ApiOperation({ summary: 'Update verification provider configuration' })
  @ApiParam({ name: 'providerId', description: 'Provider identifier' })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['providerId', 'settings', 'enabled'],
      additionalProperties: false,
      properties: {
        providerId: {
          type: 'string',
          minLength: 1,
          maxLength: 128,
          description: 'Must match the URL providerId',
        },
        settings: {
          type: 'object',
          maxProperties: 64,
          additionalProperties: { type: 'string', maxLength: 8192 },
          description: 'Replacement settings. The server seals this object and never returns it.',
          writeOnly: true,
        },
        enabled: { type: 'boolean', description: 'Whether the provider is enabled' },
      },
    },
  })
  @ApiResponse({ status: 200, description: 'Configuration updated.' })
  @ApiResponse({ status: 400, description: 'Validation error or providerId mismatch' })
  @ApiResponse({ status: 403, description: 'Admin role required' })
  @ApiResponse({ status: 404, description: 'Provider not found' })
  @ApiResponse({ status: 503, description: 'Provider settings encryption is unavailable' })
  async setProviderConfig(
    @Param('providerId') providerId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthenticatedRequest
  ) {
    const isAdmin = hasStaffPermission(req, 'admin:config:write');
    if (!isAdmin) {
      throw new HttpException(
        { statusCode: 403, error: ErrorCodes.AUTHZ_FORBIDDEN.code, message: 'Admin role required' },
        403
      );
    }

    const parsed = SetProviderConfigSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new HttpException(
        {
          statusCode: 400,
          error: ErrorCodes.VALIDATION_INPUT_INVALID.code,
          message: 'Invalid provider config',
        },
        400
      );
    }

    if (parsed.data.providerId !== providerId) {
      throw new HttpException(
        {
          statusCode: 400,
          error: ErrorCodes.VALIDATION_INPUT_INVALID.code,
          message: 'providerId in body must match URL parameter',
        },
        400
      );
    }

    const adapter = this.verificationProviderService.getAdapter(providerId);
    if (!adapter) {
      throw new HttpException(
        {
          statusCode: 404,
          error: VerificationErrorCodes.PROVIDER_NOT_FOUND,
          message: 'Provider not found',
        },
        404
      );
    }

    await this.verificationProviderService.setProviderConfig(providerId, parsed.data);

    this.logger.log(
      `Provider config updated: ${providerId} by ${privateLogId('actor', req.session.userId)}`
    );

    return { providerId, message: 'Configuration updated' };
  }

  /**
   * POST /api/admin/verification/providers/:providerId/reset-circuit-breaker
   *
   * Reset the circuit breaker for a provider back to CLOSED state.
   * Useful after a provider has recovered from an outage.
   */
  @Post('providers/:providerId/reset-circuit-breaker')
  @HttpCode(200)
  @UseGuards(StepUpGuard)
  @RequiresStepUp()
  @ApiOperation({ summary: 'Reset circuit breaker for a provider' })
  @ApiBody({ required: false, schema: { type: 'object', additionalProperties: false } })
  @ApiResponse({ status: 400, description: 'Unexpected request body' })
  @ApiParam({ name: 'providerId', description: 'Provider identifier' })
  @ApiResponse({ status: 200, description: 'Circuit breaker reset.' })
  @ApiResponse({ status: 403, description: 'Admin role required' })
  @ApiResponse({ status: 404, description: 'Provider not found' })
  async resetCircuitBreaker(
    @Param('providerId') providerId: string,
    @Req() req: AuthenticatedRequest,
    @Body() body?: unknown
  ) {
    const isAdmin = hasStaffPermission(req, 'admin:config:write');
    if (!isAdmin) {
      throw new HttpException(
        { statusCode: 403, error: ErrorCodes.AUTHZ_FORBIDDEN.code, message: 'Admin role required' },
        403
      );
    }

    assertEmptyCommandBody(body);
    const reset = this.verificationProviderService.resetCircuitBreaker(providerId);
    if (!reset) {
      throw new HttpException(
        {
          statusCode: 404,
          error: VerificationErrorCodes.PROVIDER_NOT_FOUND,
          message: 'Provider not found',
        },
        404
      );
    }

    this.logger.log(
      `Circuit breaker reset for provider: ${providerId} by ${privateLogId('actor', req.session.userId)}`
    );
    return { providerId, message: 'Circuit breaker reset' };
  }

  /**
   * POST /api/admin/verification/verify
   *
   * Run a verification through the specified provider.
   * This is a testing endpoint — in production, verification is triggered
   * automatically on profile creation.
   */
  @Post('verify')
  @HttpCode(200)
  @ApiOperation({ summary: 'Run verification (testing endpoint)' })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['providerId', 'input'],
      additionalProperties: false,
      properties: {
        providerId: {
          type: 'string',
          minLength: 1,
          maxLength: 128,
          description: 'Provider identifier',
        },
        input: {
          type: 'object',
          additionalProperties: true,
          maxProperties: maxProviderInputFields,
          description:
            'Provider-defined JSON, at most 16 KiB serialized in UTF-8. Field names contain 1–128 characters.',
        },
      },
    },
  })
  @ApiResponse({ status: 200, description: 'Verification result.' })
  @ApiResponse({ status: 400, description: 'Validation error' })
  @ApiResponse({ status: 403, description: 'Admin role required' })
  async runVerification(@Body() rawBody: unknown, @Req() req: AuthenticatedRequest) {
    const isAdmin = hasStaffPermission(req, 'verification:write');
    if (!isAdmin) {
      throw new HttpException(
        { statusCode: 403, error: ErrorCodes.AUTHZ_FORBIDDEN.code, message: 'Admin role required' },
        403
      );
    }

    const parsed = RunVerificationSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new HttpException(
        {
          statusCode: 400,
          error: ErrorCodes.VALIDATION_INPUT_INVALID.code,
          message: 'Invalid verification request',
        },
        400
      );
    }

    this.logger.log(`Verification requested: by ${privateLogId('actor', req.session.userId)}`);

    return this.verificationProviderService.verify(parsed.data.providerId, parsed.data.input);
  }
}
