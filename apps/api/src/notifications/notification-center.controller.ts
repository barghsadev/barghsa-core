import { legacyPage } from '../common/legacy-page.js';
import {
  Controller,
  Body,
  Get,
  Patch,
  Param,
  Header,
  HttpCode,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBody,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { InputFieldException } from '../common/input-field.exception.js';
import { assertEmptyCommandBody } from '../common/empty-command-body.js';
import { SessionAuthGuard } from '../session/session.guard.js';
import type { AuthenticatedRequest } from '../session/session.guard.js';
import { withInboxSession } from './notification-center.service.js';
import type {
  NotificationCenterPage,
  CursorDirection,
  NotificationFilter,
} from './notification-center.service.js';

/**
 * Notification center API (E-05, T-05.02.02).
 *
 * Profile-scoped read + read-state endpoints over `in_app_notifications`.
 * The authenticated user's active (default) profile is resolved server-side;
 * all queries are scoped to it so a caller can only see/mutate their own.
 *
 * Routes:
 *   GET   /api/v1/notifications            -> cursor-keyed page
 *   GET   /api/v1/notifications/unread-count -> lightweight unread count
 *   PATCH /api/v1/notifications/read-all   -> mark all read
 *   PATCH /api/v1/notifications/:id/read   -> mark one read
 *
 * The response envelope `{ data, next_cursor, unread_count }` is the contract
 * consumed by the notification center UI (T-05.02.03). The dedicated
 * `unread-count` route is the lightweight poll target used by the real-time
 * badge (T-05.02.04): it only counts unread rows, so a 30-second short-poll
 * costs a single COUNT query instead of transporting a full page.
 */
@ApiTags('Notification Center')
@ApiBearerAuth()
@UseGuards(SessionAuthGuard)
@Controller('api/v1/notifications')
export class NotificationCenterController {
  /**
   * GET /api/v1/notifications?cursor=&limit=&filter=&direction=
   *
   * Returns the newest page of the caller's notifications as
   * `{ data, next_cursor, unread_count }`. `filter=unread` returns only
   * unread rows. `cursor` continues pagination (older by default); pass
   * `direction=newer` to refresh with rows newer than a loaded page.
   */
  @Get()
  @ApiOperation({ summary: 'List notification-center notifications (cursor-keyed)' })
  @ApiQuery({ name: 'cursor', required: false, type: String })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  @ApiQuery({ name: 'filter', required: false, enum: ['all', 'unread'] })
  @ApiQuery({ name: 'direction', required: false, enum: ['older', 'newer'] })
  @ApiResponse({
    status: 200,
    description: '{ data, next_cursor, unread_count }',
  })
  async list(
    @Req() req: AuthenticatedRequest,
    @Query('cursor') cursor?: string,
    @Query('limit') limit?: string,
    @Query('filter') filter?: string,
    @Query('direction') direction?: string
  ): Promise<NotificationCenterPage> {
    if (filter !== undefined && filter !== 'unread' && filter !== 'all')
      throw new InputFieldException(['filter']);
    if (direction !== undefined && direction !== 'newer' && direction !== 'older')
      throw new InputFieldException(['direction']);
    if (cursor !== undefined && (typeof cursor !== 'string' || cursor.length > 128))
      throw new InputFieldException(['cursor']);
    const { limit: parsedLimit } = legacyPage(limit, undefined, 100);

    const options: {
      cursor?: string;
      limit?: number;
      filter: NotificationFilter;
      direction: CursorDirection;
    } = {
      filter: filter ?? 'all',
      direction: direction ?? 'older',
    };
    if (cursor) options.cursor = cursor;
    if (parsedLimit !== undefined) options.limit = parsedLimit;

    const actor = req.session;
    return withInboxSession(actor, (center, profileId) =>
      center.list(profileId, options, actor.userId, actor.operatingContext)
    );
  }

  /**
   * GET /api/v1/notifications/unread-count
   *
   * Lightweight poll target for the real-time bell badge (T-05.02.04).
   * Returns only `{ unread_count }` — a single COUNT query — so the frontend
   * can short-poll every 30s without transporting a full notification page.
   */
  @Get('unread-count')
  @ApiOperation({ summary: 'Fetch the current unread notification count' })
  @ApiResponse({ status: 200, description: '{ unread_count }' })
  async unreadCount(@Req() req: AuthenticatedRequest) {
    const actor = req.session;
    return withInboxSession(actor, async (center, profileId) => ({
      unread_count: await center.countUnread(profileId, actor.userId, actor.operatingContext),
    }));
  }

  @Get(':id')
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({ summary: 'Get one private notification without changing its read state' })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiResponse({ status: 200, description: 'Notification and its current read state.' })
  @ApiResponse({ status: 400, description: 'Invalid notification identifier.' })
  @ApiResponse({ status: 404, description: 'Notification not found.' })
  findOne(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    const actor = req.session;
    return withInboxSession(actor, (center, profileId) =>
      center.findOne(profileId, id, actor.userId, actor.operatingContext)
    );
  }

  /**
   * PATCH /api/v1/notifications/read-all
   *
   * Marks every unread notification in the caller's active profile as read.
   */
  @Patch('read-all')
  @HttpCode(200)
  @ApiOperation({ summary: 'Mark all notifications read' })
  @ApiBody({ required: false, schema: { type: 'object', additionalProperties: false } })
  @ApiResponse({ status: 200, description: '{ marked, unread_count }' })
  @ApiResponse({ status: 400, description: 'Unexpected body' })
  async markAllRead(@Req() req: AuthenticatedRequest, @Body() body?: unknown) {
    assertEmptyCommandBody(body);
    const actor = req.session;
    return withInboxSession(actor, async (center, profileId) => {
      const marked = await center.markAllRead(profileId, actor.userId, actor.operatingContext);
      const unread_count = await center.countUnread(
        profileId,
        actor.userId,
        actor.operatingContext
      );
      return { marked, unread_count };
    });
  }

  /**
   * PATCH /api/v1/notifications/:id/read
   *
   * Marks a single notification read (404 if it does not belong to the
   * caller's active profile).
   */
  @Patch(':id/read')
  @HttpCode(200)
  @ApiOperation({ summary: 'Mark one notification read' })
  @ApiBody({ required: false, schema: { type: 'object', additionalProperties: false } })
  @ApiResponse({ status: 200, description: '{ id, is_read, unread_count }' })
  @ApiResponse({ status: 400, description: 'Invalid notification identifier or unexpected body' })
  @ApiResponse({ status: 404, description: 'Notification not found' })
  async markRead(
    @Param('id') id: string,
    @Req() req: AuthenticatedRequest,
    @Body() body?: unknown
  ) {
    assertEmptyCommandBody(body);
    const actor = req.session;
    return withInboxSession(actor, async (center, profileId) => {
      await center.markRead(profileId, id, actor.userId, actor.operatingContext);
      const unread_count = await center.countUnread(
        profileId,
        actor.userId,
        actor.operatingContext
      );
      return { id, is_read: true, unread_count };
    });
  }
}
