import { privateLogId } from '@barghsa/shared/log-privacy';
import { readWithCurrentAccount } from '../session/account-session-read.js';
import { ApiZodBody } from '../openapi/zod-body.decorator.js';
import { ApiEmptyCommandBody, assertEmptyCommandBody } from '../common/empty-command-body.js';
import {
  Body,
  Controller,
  Delete,
  Get,
  Post,
  Put,
  HttpCode,
  HttpException,
  Logger,
  Param,
  ParseUUIDPipe,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBody, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ProfilesService } from './profiles.service.js';
import { AgentsService } from './agents.service.js';
import { RequiresStepUp, StepUpGuard } from '../session/step-up.guard.js';
import { z } from 'zod';
import { SessionAuthGuard } from '../session/session.guard.js';
import type { AuthenticatedRequest } from '../session/session.guard.js';
import { RateLimit } from '../rate-limit/rate-limit.decorator.js';
import { ErrorCodes } from '@barghsa/shared/errors';
import { parseProfileFormInput } from './profile-form-input-fields.js';
import {
  validateNationalId,
  validatePostalCode,
  validateLegalNationalIdentifier,
} from '@barghsa/shared/validation';

const addressFields = z.strictObject({
  provinceId: z.string().trim().uuid(),
  cityId: z.string().trim().uuid(),
  fullAddress: z.string().trim().min(1).max(500),
  postalCode: z.string().trim().length(10).refine(validatePostalCode),
});
const commandKey = z.string().uuid().optional();
const addressFieldNames = Object.keys(addressFields.shape);
const createAddressInput = addressFields.extend({
  mainAddress: z.boolean().optional(),
  idempotencyKey: commandKey,
});
const updateAddressInput = addressFields
  .partial()
  .extend({ idempotencyKey: commandKey })
  .refine((data) => Object.keys(data).some((field) => field !== 'idempotencyKey'));

const updateProfileInput = addressFields
  .partial()
  .extend({
    title: z.string().trim().max(50).optional(),
    firstName: z.string().trim().min(1).max(100).optional(),
    lastName: z.string().trim().min(1).max(100).optional(),
    nationalId: z.string().trim().length(10).refine(validateNationalId).optional(),
    legalName: z.string().trim().min(1).max(200).optional(),
    nationalIdentifier: z
      .string()
      .trim()
      .length(11)
      .refine(validateLegalNationalIdentifier)
      .optional(),
    idempotencyKey: commandKey,
  })
  .refine((data) => Object.keys(data).some((field) => field !== 'idempotencyKey'))
  .refine((data) => {
    const values = [data.provinceId, data.cityId, data.fullAddress, data.postalCode];
    return (
      values.every((value) => value === undefined) || values.every((value) => value !== undefined)
    );
  });
const profileFieldNames = [
  ...addressFieldNames,
  'title',
  'firstName',
  'lastName',
  'nationalId',
  'legalName',
  'nationalIdentifier',
];

const ownershipDecisionInput = z.strictObject({ transferId: z.uuid() });
const ownershipDecisionResponse = (status: 'Completed' | 'Declined' | 'Cancelled') =>
  ApiResponse({
    status: 200,
    schema: {
      type: 'object',
      required: ['profileId', 'transferId', 'status'],
      properties: {
        profileId: { type: 'string', format: 'uuid' },
        transferId: { type: 'string', format: 'uuid' },
        status: { type: 'string', enum: [status] },
      },
    },
  });

const ownershipTransferInput = z.strictObject({
  newOwnerUserId: z.string().trim().min(1).max(128),
});

@ApiTags('Profiles')
@Controller('api/profiles')
@UseGuards(SessionAuthGuard)
export class ProfilesController {
  private readonly logger = new Logger(ProfilesController.name);

  constructor(
    private readonly profilesService: ProfilesService,
    private readonly agentsService: AgentsService
  ) {}

  /**
   * GET /api/profiles
   *
   * Returns all profiles for the authenticated user, along with
   * default/active profile info. Used by the app-level profile
   * check middleware (T-03.01.01) after login to determine whether
   * to redirect to onboarding, show profile selector, or proceed.
   */
  @Get()
  @HttpCode(200)
  @RateLimit({ namespace: 'profiles:list:user', limit: 60, windowMs: 60_000 })
  @ApiOperation({ summary: 'List profiles for the authenticated user' })
  @ApiResponse({
    status: 200,
    description: 'List of user profiles.',
    schema: {
      type: 'object',
      properties: {
        profiles: { type: 'array', items: { type: 'object' } },
        hasDefault: { type: 'boolean' },
        activeProfileId: { type: 'string', nullable: true },
      },
    },
  })
  @ApiResponse({ status: 401, description: 'Not authenticated' })
  async listProfiles(@Req() req: AuthenticatedRequest) {
    const userId = req.session.userId;
    const result = await readWithCurrentAccount(req.session, (client) =>
      this.profilesService.getProfilesByUserId(userId, client)
    );

    this.logger.debug(
      `User ${privateLogId('actor', userId)}: ${result.profiles.length} profile(s), default=${result.hasDefault}`
    );

    return result;
  }

  /**
   * POST /api/profiles/switch/:profileId
   *
   * Switches the user's active profile. The active profile is the one whose
   * data the app dashboard displays. Used by the sidebar profile switcher
   * (T-03.03.01).
   *
   * Enforcement: the user must have access to the target profile — either as
   * the owner or as an active agent of a legal profile.
   */
  @ApiEmptyCommandBody()
  @Post('switch/:profileId')
  @HttpCode(200)
  @RateLimit({ namespace: 'profiles:switch:user', limit: 30, windowMs: 60_000 })
  @ApiOperation({ summary: 'Switch the active profile' })
  @ApiResponse({
    status: 200,
    description: 'Active profile switched.',
    schema: { type: 'object', properties: { activeProfileId: { type: 'string', nullable: true } } },
  })
  @ApiResponse({ status: 400, description: 'Invalid profile identifier or unexpected body.' })
  @ApiResponse({ status: 401, description: 'Not authenticated' })
  @ApiResponse({ status: 403, description: 'Invalid CSRF token' })
  @ApiResponse({ status: 404, description: 'Profile not found' })
  async switchProfile(
    @Param('profileId', new ParseUUIDPipe()) profileId: string,
    @Req() req: AuthenticatedRequest,
    @Body() body?: unknown
  ): Promise<{ activeProfileId: string | null }> {
    assertEmptyCommandBody(body);
    const userId = req.session.userId;

    await this.profilesService.setDefaultProfile(req.session, profileId);

    this.logger.log(
      `User ${privateLogId('actor', userId)} switched active profile to ${privateLogId('profile', profileId)}`
    );
    return { activeProfileId: profileId };
  }

  /**
   * POST /api/profiles/default/:profileId
   *
   * Persist the current user's choice among owned and active-agent profiles.
   */
  @ApiEmptyCommandBody()
  @Post('default/:profileId')
  @HttpCode(200)
  @RateLimit({ namespace: 'profiles:set-default:user', limit: 20, windowMs: 60_000 })
  @ApiOperation({ summary: 'Choose a default from accessible profiles' })
  @ApiResponse({
    status: 200,
    description: 'Default profile saved for the authenticated user.',
    schema: { type: 'object', properties: { activeProfileId: { type: 'string' } } },
  })
  @ApiResponse({ status: 400, description: 'Invalid profile identifier or unexpected body.' })
  @ApiResponse({ status: 401, description: 'Not authenticated.' })
  @ApiResponse({ status: 404, description: 'Profile is unavailable to this user.' })
  async chooseDefaultProfile(
    @Param('profileId', new ParseUUIDPipe()) profileId: string,
    @Req() req: AuthenticatedRequest,
    @Body() body?: unknown
  ): Promise<{ activeProfileId: string }> {
    assertEmptyCommandBody(body);
    await this.profilesService.setDefaultProfile(req.session, profileId);
    return { activeProfileId: profileId };
  }

  /** Legacy owner-only default selection route. */
  @ApiEmptyCommandBody()
  @Post(':id/set-default')
  @HttpCode(200)
  @RateLimit({ namespace: 'profiles:set-default:user', limit: 20, windowMs: 60_000 })
  @ApiOperation({ summary: 'Set a profile as default' })
  @ApiResponse({ status: 200, description: 'Profile set as default.' })
  @ApiResponse({ status: 400, description: 'Invalid profile identifier or unexpected body.' })
  @ApiResponse({ status: 401, description: 'Not authenticated' })
  @ApiResponse({ status: 404, description: 'Profile not found' })
  async setDefaultProfile(
    @Param('id', new ParseUUIDPipe()) profileId: string,
    @Req() req: AuthenticatedRequest,
    @Body() body?: unknown
  ): Promise<{ message: string }> {
    assertEmptyCommandBody(body);
    const userId = req.session.userId;

    await this.profilesService.setDefaultProfile(req.session, profileId, true);

    this.logger.log(
      `Profile ${privateLogId('profile', profileId)} set as default for user ${privateLogId('actor', userId)}`
    );
    return { message: 'Profile set as default.' };
  }

  /**
   * GET /api/profiles/verification-status
   *
   * Returns the verification context for the authenticated user's
   * active (default) profile. The frontend uses this to show/hide
   * the verification banner, auto-verify button, and block new
   * commercial orders (T-03.01.02).
   *
   * Response fields:
   * - `activeProfileId` — the user's default profile ID (null if none)
   * - `profileStatus` — profile lifecycle status (null if no profile)
   * - `isVerified` — whether the active profile is VERIFIED
   * - `verificationRequired` — whether the system requires verification
   * - `verificationMethod` — configured method ('api' | 'manual')
   * - `canAutoVerify` — true when api method is available and profile is not verified
   */
  @Get('verification-status')
  @HttpCode(200)
  @RateLimit({ namespace: 'profiles:verification:status', limit: 60, windowMs: 60_000 })
  @ApiOperation({ summary: 'Get profile verification status for the authenticated user' })
  @ApiResponse({
    status: 200,
    description: 'Verification status context.',
    schema: {
      type: 'object',
      properties: {
        activeProfileId: { type: 'string', nullable: true },
        profileStatus: { type: 'string', nullable: true },
        isVerified: { type: 'boolean' },
        verificationRequired: { type: 'boolean' },
        verificationMethod: { type: 'string', enum: ['api', 'manual'] },
        canAutoVerify: { type: 'boolean' },
        verificationSubmittedAt: { type: 'string', format: 'date-time', nullable: true },
        verificationNotice: {
          type: 'object',
          nullable: true,
          required: ['id', 'localizedContent'],
          properties: {
            id: { type: 'string', format: 'uuid' },
            localizedContent: {
              type: 'object',
              additionalProperties: {
                type: 'object',
                required: ['title', 'body'],
                properties: { title: { type: 'string' }, body: { type: 'string' } },
              },
            },
          },
        },
      },
    },
  })
  @ApiResponse({ status: 401, description: 'Not authenticated' })
  async getVerificationStatus(@Req() req: AuthenticatedRequest) {
    const userId = req.session.userId;
    const result = await this.profilesService.getVerificationStatus(req.session);

    this.logger.debug(
      `User ${privateLogId('actor', userId)}: verification status — verified=${result.isVerified}, required=${result.verificationRequired}, method=${result.verificationMethod}`
    );

    return result;
  }

  /**
   * POST /api/profiles/:id/verify
   *
   * External verification is unavailable until a real provider is configured.
   */
  @Post(':id/verify')
  @HttpCode(200)
  @RateLimit({ namespace: 'profiles:verify:user', limit: 10, windowMs: 60_000 })
  @ApiOperation({ summary: 'Auto-verify a profile via API method' })
  @ApiBody({ required: false, schema: { type: 'object', additionalProperties: false } })
  @ApiResponse({ status: 503, description: 'Identity verification provider unavailable.' })
  @ApiResponse({ status: 400, description: 'Invalid profile identifier or unexpected body.' })
  @ApiResponse({ status: 401, description: 'Not authenticated' })
  @ApiResponse({ status: 403, description: 'Invalid CSRF token' })
  @ApiResponse({ status: 404, description: 'Profile not found' })
  @ApiResponse({ status: 409, description: 'Profile is already verified.' })
  async verifyProfile(
    @Param('id', new ParseUUIDPipe()) profileId: string,
    @Req() req: AuthenticatedRequest,
    @Body() body?: unknown
  ): Promise<{ message: string }> {
    assertEmptyCommandBody(body);
    return this.profilesService.verifyProfileApi(req.session, profileId);
  }

  @Get('ownership-transfers')
  @HttpCode(200)
  async listOwnershipTransfers(@Req() req: AuthenticatedRequest) {
    return readWithCurrentAccount(req.session, (client) =>
      this.agentsService.listOwnershipTransfers(req.session.userId, client)
    );
  }

  @Post(':profileId/ownership-accept')
  @HttpCode(200)
  @ApiZodBody(ownershipDecisionInput)
  @ownershipDecisionResponse('Completed')
  @RequiresStepUp()
  @UseGuards(StepUpGuard)
  async acceptOwnership(
    @Param('profileId') profileId: string,
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest
  ) {
    return this.resolveOwnership(profileId, body, req, 'accept');
  }

  @Post(':profileId/ownership-decline')
  @HttpCode(200)
  @ApiZodBody(ownershipDecisionInput)
  @ownershipDecisionResponse('Declined')
  @RequiresStepUp()
  @UseGuards(StepUpGuard)
  async declineOwnership(
    @Param('profileId') profileId: string,
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest
  ) {
    return this.resolveOwnership(profileId, body, req, 'decline');
  }

  @Post(':profileId/ownership-cancel')
  @HttpCode(200)
  @ApiZodBody(ownershipDecisionInput)
  @ownershipDecisionResponse('Cancelled')
  @RequiresStepUp()
  @UseGuards(StepUpGuard)
  async cancelOwnership(
    @Param('profileId') profileId: string,
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest
  ) {
    return this.resolveOwnership(profileId, body, req, 'cancel');
  }

  private resolveOwnership(
    profileId: string,
    body: unknown,
    req: AuthenticatedRequest,
    decision: 'accept' | 'decline' | 'cancel'
  ) {
    const parsed = ownershipDecisionInput.safeParse(body);
    if (!parsed.success || !z.uuid().safeParse(profileId).success) {
      throw new HttpException(
        { statusCode: 400, error: ErrorCodes.VALIDATION_INPUT_INVALID.code },
        400
      );
    }
    return this.agentsService.resolveOwnershipTransfer(
      profileId,
      parsed.data.transferId,
      req.session,
      decision
    );
  }

  /**
   * GET /api/profiles/:id
   *
   * Returns full profile details including addresses and legal entity
   * information (if the profile is a legal entity). Used by the profile
   * settings page (T-03.03.03).
   */
  @Get(':id')
  @HttpCode(200)
  @RateLimit({ namespace: 'profiles:get:user', limit: 60, windowMs: 60_000 })
  @ApiOperation({ summary: 'Get profile details with addresses and legal info' })
  @ApiResponse({ status: 200, description: 'Profile details.' })
  @ApiResponse({ status: 400, description: 'Invalid profile identifier.' })
  @ApiResponse({ status: 401, description: 'Not authenticated' })
  @ApiResponse({ status: 404, description: 'Profile not found' })
  async getProfile(
    @Param('id', new ParseUUIDPipe()) profileId: string,
    @Req() req: AuthenticatedRequest
  ) {
    const userId = req.session.userId;
    const details = await readWithCurrentAccount(req.session, async (client) => {
      const profile = await this.profilesService.getProfileById(profileId, client, userId);
      if (!profile) return null;
      const addresses = await this.profilesService.getProfileAddresses(profileId, client);
      const legalInfo =
        profile.profileType === 'LEGAL'
          ? await this.profilesService.getLegalProfileInfo(profileId, client)
          : null;
      const canEditIdentity = await this.profilesService.canEditIndividualIdentity(
        userId,
        profile,
        client
      );
      // A staff archive can close an individual profile without locking its owner.
      if (!(await this.profilesService.getProfileById(profileId, client, userId))) return null;
      return {
        canEditIdentity,
        id: profile.id,
        profileType: profile.profileType,
        isDefault: profile.isDefault,
        status: profile.status,
        title: profile.title,
        firstName: profile.firstName,
        lastName: profile.lastName,
        nationalId: profile.nationalId,
        createdAt: profile.createdAt,
        updatedAt: profile.updatedAt,
        addresses,
        legalInfo,
      };
    });
    if (!details) {
      throw new HttpException({ statusCode: 404, error: ErrorCodes.NOT_FOUND_RESOURCE.code }, 404);
    }
    return details;
  }

  /**
   * PUT /api/profiles/:id
   *
   * Updates editable profile fields. Address fields are editable; identity
   * fields (first name, last name, national ID for individuals; legal name,
   * national identifier for legal entities) are read-only after verification.
   * Staff can always update their own individual profile.
   *
   * Address changes create a new address record (historical addresses retained).
   */
  @Put(':id')
  @HttpCode(200)
  @RateLimit({ namespace: 'profiles:update:user', limit: 30, windowMs: 60_000 })
  @ApiOperation({ summary: 'Update profile fields' })
  @ApiZodBody(updateProfileInput)
  @ApiResponse({ status: 200, description: 'Profile updated.' })
  @ApiResponse({ status: 400, description: 'Validation error' })
  @ApiResponse({ status: 401, description: 'Not authenticated' })
  @ApiResponse({ status: 403, description: 'Field is read-only after verification' })
  @ApiResponse({ status: 404, description: 'Profile not found' })
  async updateProfile(
    @Param('id', new ParseUUIDPipe()) profileId: string,
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest
  ) {
    const userId = req.session.userId;

    const parsed = await parseProfileFormInput(
      updateProfileInput,
      body,
      profileFieldNames,
      [...profileFieldNames, 'idempotencyKey'],
      (input) => this.profilesService.assertProfileFormAuthority(req.session, profileId, input)
    );
    const updated = await this.profilesService.updateProfile(req.session, profileId, parsed);

    this.logger.log(
      `Profile ${privateLogId('profile', profileId)} updated for user ${privateLogId('actor', userId)}`
    );

    return {
      id: updated.id,
      profileType: updated.profileType,
      isDefault: updated.isDefault,
      status: updated.status,
      title: updated.title,
      firstName: updated.firstName,
      lastName: updated.lastName,
      nationalId: updated.nationalId,
      updatedAt: updated.updatedAt,
    };
  }

  /**
   * GET /api/profiles/:profileId/addresses
   *
   * Returns all addresses for the specified profile. The main address
   * is listed first. The user must own the profile.
   */
  @Get(':profileId/addresses')
  @HttpCode(200)
  @RateLimit({ namespace: 'profiles:addresses:list:user', limit: 60, windowMs: 60_000 })
  @ApiOperation({ summary: 'List addresses for a profile' })
  @ApiResponse({ status: 200, description: 'List of addresses.' })
  @ApiResponse({ status: 401, description: 'Not authenticated' })
  @ApiResponse({ status: 404, description: 'Profile not found' })
  async listAddresses(
    @Param('profileId', new ParseUUIDPipe()) profileId: string,
    @Req() req: AuthenticatedRequest
  ) {
    const userId = req.session.userId;

    return readWithCurrentAccount(req.session, async (client) => {
      await this.profilesService.requireAddressEditor(userId, profileId, client, 'read');
      const addresses = await this.profilesService.getProfileAddresses(profileId, client);
      await this.profilesService.requireAddressEditor(userId, profileId, client, 'read');
      return { addresses };
    });
  }

  @Get(':profileId/addresses/access')
  @RateLimit({ namespace: 'profiles:addresses:access:user', limit: 60, windowMs: 60_000 })
  @ApiOperation({ summary: 'Check access to manage saved addresses on a profile' })
  @ApiResponse({ status: 200, description: 'Address management access for this profile.' })
  @ApiResponse({ status: 404, description: 'Profile unavailable for address management.' })
  addressAccess(
    @Param('profileId', new ParseUUIDPipe()) profileId: string,
    @Req() req: AuthenticatedRequest
  ) {
    return readWithCurrentAccount(req.session, async (client) => {
      await this.profilesService.requireAddressEditor(
        req.session.userId,
        profileId,
        client,
        'read'
      );
      return { profileId, canEdit: true };
    });
  }

  @Get(':profileId/addresses/:addressId')
  @RateLimit({ namespace: 'profiles:addresses:detail:user', limit: 60, windowMs: 60_000 })
  @ApiOperation({ summary: 'Get one saved address for a profile' })
  @ApiResponse({ status: 200, description: 'Address details.' })
  @ApiResponse({ status: 404, description: 'Profile or address unavailable.' })
  addressDetail(
    @Param('profileId', new ParseUUIDPipe()) profileId: string,
    @Param('addressId', new ParseUUIDPipe()) addressId: string,
    @Req() req: AuthenticatedRequest
  ) {
    const userId = req.session.userId;
    return readWithCurrentAccount(req.session, async (client) => {
      await this.profilesService.requireAddressEditor(userId, profileId, client, 'read');
      const [address] = await this.profilesService.getProfileAddresses(
        profileId,
        client,
        addressId
      );
      if (!address)
        throw new HttpException(
          { statusCode: 404, error: ErrorCodes.NOT_FOUND_RESOURCE.code },
          404
        );
      await this.profilesService.requireAddressEditor(userId, profileId, client, 'read');
      return address;
    });
  }

  /**
   * POST /api/profiles/:profileId/addresses
   *
   * Creates a new address for the profile. If the profile has no existing
   * main address, the new address is automatically set as main.
   */
  @Post(':profileId/addresses')
  @ApiZodBody(createAddressInput)
  @HttpCode(201)
  @RateLimit({ namespace: 'profiles:addresses:create:user', limit: 20, windowMs: 60_000 })
  @ApiOperation({ summary: 'Create a new address for a profile' })
  @ApiResponse({ status: 201, description: 'Address created.' })
  @ApiResponse({
    status: 400,
    description:
      'Validation error. error.fields may list provinceId, cityId, fullAddress or postalCode. Submitted values and validator messages are never returned.',
  })
  @ApiResponse({ status: 401, description: 'Not authenticated' })
  @ApiResponse({ status: 404, description: 'Profile not found' })
  async createAddress(
    @Param('profileId', new ParseUUIDPipe()) profileId: string,
    @Body()
    body: {
      provinceId: string;
      cityId: string;
      fullAddress: string;
      postalCode: string;
      mainAddress?: boolean;
      idempotencyKey?: string;
    },
    @Req() req: AuthenticatedRequest
  ) {
    const userId = req.session.userId;

    const parsed = await parseProfileFormInput(
      createAddressInput,
      body,
      addressFieldNames,
      [...addressFieldNames, 'mainAddress', 'idempotencyKey'],
      () => this.profilesService.assertAddressFormAuthority(req.session, profileId)
    );
    const address = await this.profilesService.createAddress(req.session, profileId, parsed);

    this.logger.log(
      `Address ${address.id} created for profile ${privateLogId('profile', profileId)} by user ${privateLogId('actor', userId)}`
    );
    return address;
  }

  /**
   * PUT /api/profiles/:profileId/addresses/:addressId
   *
   * Updates an address's fields. Only the address data fields (province,
   * city, full address, postal code) can be updated. To change the main
   * address flag, use POST set-main.
   */
  @Put(':profileId/addresses/:addressId')
  @ApiZodBody(updateAddressInput)
  @HttpCode(200)
  @RateLimit({ namespace: 'profiles:addresses:update:user', limit: 20, windowMs: 60_000 })
  @ApiOperation({ summary: 'Update an address' })
  @ApiResponse({ status: 200, description: 'Address updated.' })
  @ApiResponse({
    status: 400,
    description:
      'Validation error. error.fields may list provinceId, cityId, fullAddress or postalCode. Submitted values and validator messages are never returned.',
  })
  @ApiResponse({ status: 401, description: 'Not authenticated' })
  @ApiResponse({ status: 404, description: 'Address or profile not found' })
  async updateAddress(
    @Param('profileId', new ParseUUIDPipe()) profileId: string,
    @Param('addressId', new ParseUUIDPipe()) addressId: string,
    @Body()
    body: {
      provinceId?: string;
      cityId?: string;
      fullAddress?: string;
      postalCode?: string;
      idempotencyKey?: string;
    },
    @Req() req: AuthenticatedRequest
  ) {
    const userId = req.session.userId;

    const parsed = await parseProfileFormInput(
      updateAddressInput,
      body,
      addressFieldNames,
      [...addressFieldNames, 'idempotencyKey'],
      () => this.profilesService.assertAddressFormAuthority(req.session, profileId, addressId)
    );
    const address = await this.profilesService.updateAddress(
      req.session,
      profileId,
      addressId,
      parsed
    );

    this.logger.log(
      `Address ${addressId} updated for profile ${privateLogId('profile', profileId)} by user ${privateLogId('actor', userId)}`
    );
    return address;
  }

  /**
   * DELETE /api/profiles/:profileId/addresses/:addressId
   *
   * Deletes an address. The main address cannot be deleted without setting
   * a new main first. Historical order snapshots remain unchanged.
   */
  @ApiEmptyCommandBody()
  @Delete(':profileId/addresses/:addressId')
  @HttpCode(200)
  @RateLimit({ namespace: 'profiles:addresses:delete:user', limit: 20, windowMs: 60_000 })
  @ApiOperation({ summary: 'Delete an address' })
  @ApiResponse({ status: 200, description: 'Address deleted.' })
  @ApiResponse({
    status: 400,
    description:
      'Invalid address identifier, unexpected body or address is the current main address.',
  })
  @ApiResponse({ status: 401, description: 'Not authenticated' })
  @ApiResponse({ status: 404, description: 'Address or profile not found' })
  async deleteAddress(
    @Param('profileId', new ParseUUIDPipe()) profileId: string,
    @Param('addressId', new ParseUUIDPipe()) addressId: string,
    @Req() req: AuthenticatedRequest,
    @Body() body?: unknown
  ) {
    assertEmptyCommandBody(body);
    const userId = req.session.userId;
    await this.profilesService.deleteAddress(req.session, profileId, addressId);
    this.logger.log(
      `Address ${addressId} deleted for profile ${privateLogId('profile', profileId)} by user ${privateLogId('actor', userId)}`
    );
    return { message: 'Address deleted successfully.' };
  }

  /**
   * POST /api/profiles/:profileId/addresses/:addressId/set-main
   *
   * Sets an address as the main address for the profile. Only one address
   * can be main at a time. The previous main address is unset. Idempotent
   * — if the address is already main, returns success.
   */
  @ApiEmptyCommandBody()
  @Post(':profileId/addresses/:addressId/set-main')
  @HttpCode(200)
  @RateLimit({ namespace: 'profiles:addresses:set-main:user', limit: 20, windowMs: 60_000 })
  @ApiOperation({ summary: 'Set an address as the main address' })
  @ApiResponse({ status: 200, description: 'Address set as main.' })
  @ApiResponse({ status: 400, description: 'Invalid address identifier or unexpected body.' })
  @ApiResponse({ status: 401, description: 'Not authenticated' })
  @ApiResponse({ status: 404, description: 'Address or profile not found' })
  async setMainAddress(
    @Param('profileId', new ParseUUIDPipe()) profileId: string,
    @Param('addressId', new ParseUUIDPipe()) addressId: string,
    @Req() req: AuthenticatedRequest,
    @Body() body?: unknown
  ) {
    assertEmptyCommandBody(body);
    const userId = req.session.userId;
    const address = await this.profilesService.setMainAddress(req.session, profileId, addressId);
    this.logger.log(
      `Address ${addressId} set as main for profile ${privateLogId('profile', profileId)} by user ${privateLogId('actor', userId)}`
    );
    return address;
  }

  /**
   * POST /api/profiles/:profileId/transfer-ownership
   *
   * Initiates an ownership transfer for a legal profile. The caller must
   * be the current profile owner (profiles.user_id). The target user
   * must be an existing agent of the profile. Creates a pending transfer
   * record that the new owner must accept.
   *
   * Only one pending transfer per profile is allowed at a time.
   * Transfers expire after 7 days if not accepted.
   */
  @RequiresStepUp()
  @UseGuards(StepUpGuard)
  @Post(':profileId/transfer-ownership')
  @HttpCode(201)
  @RateLimit({ namespace: 'profiles:transfer-ownership:initiate', limit: 5, windowMs: 60_000 })
  @ApiOperation({ summary: 'Initiate ownership transfer for a legal profile' })
  @ApiResponse({ status: 201, description: 'Ownership transfer initiated.' })
  @ApiResponse({
    status: 400,
    description: 'Validation error — target not an agent, or not a legal profile.',
  })
  @ApiResponse({ status: 401, description: 'Not authenticated' })
  @ApiResponse({ status: 403, description: 'Only the profile owner can initiate transfer' })
  @ApiResponse({ status: 404, description: 'Profile not found' })
  @ApiResponse({ status: 409, description: 'A pending transfer already exists' })
  @ApiZodBody(ownershipTransferInput)
  async initiateOwnershipTransfer(
    @Param('profileId') profileId: string,
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest
  ) {
    const userId = req.session.userId;

    const parsed = ownershipTransferInput.safeParse(body);
    if (!parsed.success || !z.uuid().safeParse(profileId).success) {
      throw new HttpException(
        {
          statusCode: 400,
          error: ErrorCodes.VALIDATION_INPUT_MISSING.code,
          message: 'newOwnerUserId is required',
        },
        400
      );
    }

    const result = await this.agentsService.initiateOwnershipTransfer(
      profileId,
      parsed.data.newOwnerUserId,
      req.session
    );

    this.logger.log(
      `Ownership transfer ${result.id} initiated for profile ${privateLogId('profile', profileId)} by user ${privateLogId('actor', userId)}`
    );

    return result;
  }
}
