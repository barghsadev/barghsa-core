import { legacyPage } from '../common/legacy-page.js';
import {
  Controller,
  Body,
  Get,
  Patch,
  Param,
  Post,
  HttpCode,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBody,
  ApiOperation,
  ApiQuery,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import '@barghsa/shared/errors';
import { assertEmptyCommandBody } from '../common/empty-command-body.js';
import { NotificationsService } from './notifications.service.js';
import { SessionAuthGuard } from '../session/session.guard.js';
import type { AuthenticatedRequest } from '../session/session.guard.js';

@ApiTags('Notifications')
@ApiBearerAuth()
@UseGuards(SessionAuthGuard)
@Controller('api/notifications')
export class NotificationsController {
  constructor(private readonly notificationsService: NotificationsService) {}

  /**
   * GET /api/notifications
   *
   * Get in-app notifications for the authenticated user.
   * Most recent notifications first.
   */
  @Get()
  @ApiOperation({ summary: 'Get in-app notifications for current user' })
  @ApiQuery({
    name: 'limit',
    required: false,
    type: Number,
    description: 'Max results (default 50)',
  })
  @ApiQuery({
    name: 'offset',
    required: false,
    type: Number,
    description: 'Pagination offset (default 0)',
  })
  @ApiResponse({ status: 200, description: 'List of notifications with total and unread count.' })
  async findByUser(
    @Req() req: AuthenticatedRequest,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string
  ) {
    const page = legacyPage(limit, offset, 100);
    return this.notificationsService.findByUser(req.session, page.limit ?? 50, page.offset ?? 0);
  }

  /**
   * GET /api/notifications/unread-count
   *
   * Get the count of unread notifications for the authenticated user.
   */
  @Get('unread-count')
  @ApiOperation({ summary: 'Get unread notification count' })
  @ApiResponse({ status: 200, description: 'Unread notification count.' })
  async countUnread(@Req() req: AuthenticatedRequest) {
    const count = await this.notificationsService.countUnread(req.session);
    return { unreadCount: count };
  }

  /**
   * PATCH /api/notifications/:id/read
   *
   * Mark a single notification as read.
   */
  @Patch(':id/read')
  @HttpCode(200)
  @ApiOperation({ summary: 'Mark a notification as read' })
  @ApiBody({ required: false, schema: { type: 'object', additionalProperties: false } })
  @ApiResponse({ status: 200, description: 'Notification marked as read.' })
  @ApiResponse({ status: 400, description: 'Invalid notification identifier or unexpected body' })
  @ApiResponse({ status: 404, description: 'Notification not found' })
  async markAsRead(
    @Param('id') id: string,
    @Req() req: AuthenticatedRequest,
    @Body() body?: unknown
  ) {
    assertEmptyCommandBody(body);
    await this.notificationsService.markAsRead(id, req.session);
    return { message: 'Notification marked as read' };
  }

  /**
   * POST /api/notifications/read-all
   *
   * Mark all notifications as read for the authenticated user.
   */
  @Post('read-all')
  @HttpCode(200)
  @ApiOperation({ summary: 'Mark all notifications as read' })
  @ApiBody({ required: false, schema: { type: 'object', additionalProperties: false } })
  @ApiResponse({ status: 200, description: 'All notifications marked as read.' })
  @ApiResponse({ status: 400, description: 'Unexpected body' })
  async markAllAsRead(@Req() req: AuthenticatedRequest, @Body() body?: unknown) {
    assertEmptyCommandBody(body);
    await this.notificationsService.markAllAsRead(req.session);
    return { message: 'All notifications marked as read' };
  }
}
