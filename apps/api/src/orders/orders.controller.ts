import { privateLogId } from '@barghsa/shared/log-privacy';
import { z } from 'zod';
import { validatePostalCode } from '@barghsa/shared/validation';
import { ApiZodBody } from '../openapi/zod-body.decorator.js';
import {
  Body,
  Controller,
  Get,
  Post,
  HttpCode,
  HttpException,
  Logger,
  Param,
  ParseUUIDPipe,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBody, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { assertEmptyCommandBody } from '../common/empty-command-body.js';
import { OrdersService } from './orders.service.js';
import { SessionAuthGuard } from '../session/session.guard.js';
import type { AuthenticatedRequest } from '../session/session.guard.js';
import { RateLimit } from '../rate-limit/rate-limit.decorator.js';
import { ErrorCodes } from '@barghsa/shared/errors';

const createOrderInput = z.strictObject({
  profileId: z.string().uuid(),
  productId: z.string().uuid(),
  orderType: z.enum(['electricity', 'savings', 'solar']),
  address: z.strictObject({
    provinceId: z.string().trim().uuid(),
    cityId: z.string().trim().uuid(),
    fullAddress: z.string().trim().min(1).max(500),
    postalCode: z.string().trim().length(10).refine(validatePostalCode),
  }),
  giftCode: z.string().trim().min(1).max(100).optional(),
});

@ApiTags('Orders')
@Controller('api/orders')
@UseGuards(SessionAuthGuard)
export class OrdersController {
  private readonly logger = new Logger(OrdersController.name);

  constructor(private readonly ordersService: OrdersService) {}

  /**
   * POST /api/orders
   *
   * Creates a new order with an address snapshot. The address values are
   * copied at order time (not foreign key) so the order remains accurate
   * even if the user updates their saved address later.
   *
   * Requires current session, owner/Manager authority on the submitted profile,
   * commercial verification policy and an active product, held through commit.
   */
  @Post()
  @HttpCode(201)
  @RateLimit({ namespace: 'orders:create:user', limit: 20, windowMs: 60_000 })
  @ApiOperation({ summary: 'Create a new order with address snapshot' })
  @ApiZodBody(createOrderInput)
  @ApiResponse({ status: 201, description: 'Order created.' })
  @ApiResponse({ status: 400, description: 'Validation error' })
  @ApiResponse({ status: 401, description: 'Not authenticated' })
  @ApiResponse({ status: 404, description: 'Profile or product not found' })
  async createOrder(@Body() body: unknown, @Req() req: AuthenticatedRequest) {
    const userId = req.session.userId;

    const parsed = createOrderInput.safeParse(body);
    if (!parsed.success)
      throw new HttpException(
        { statusCode: 400, error: ErrorCodes.VALIDATION_INPUT_INVALID.code },
        400
      );
    const { giftCode, ...input } = parsed.data;
    const order = await this.ordersService.createOrder(
      req.session,
      {
        ...input,
        ...(giftCode !== undefined ? { giftCode } : {}),
      },
      req.ip ?? 'unknown'
    );

    this.logger.log(`Order ${order.id} created for user ${privateLogId('actor', userId)}`);
    return order;
  }

  /**
   * GET /api/orders
   *
   * Lists all orders for the authenticated user, most recent first.
   */
  @Get()
  @HttpCode(200)
  @RateLimit({ namespace: 'orders:list:user', limit: 60, windowMs: 60_000 })
  @ApiOperation({ summary: 'List orders for the authenticated user' })
  @ApiResponse({ status: 200, description: 'List of orders.' })
  @ApiResponse({ status: 401, description: 'Not authenticated' })
  async listOrders(@Req() req: AuthenticatedRequest) {
    const userId = req.session.userId;
    const orders = await this.ordersService.listOrders(userId);
    return { orders };
  }

  /**
   * GET /api/orders/:id
   *
   * Returns a single order by id, scoped to the authenticated user.
   */
  @Get(':id')
  @HttpCode(200)
  @RateLimit({ namespace: 'orders:get:user', limit: 60, windowMs: 60_000 })
  @ApiOperation({ summary: 'Get order details' })
  @ApiResponse({ status: 200, description: 'Order details.' })
  @ApiResponse({ status: 401, description: 'Not authenticated' })
  @ApiResponse({ status: 404, description: 'Order not found' })
  async getOrder(
    @Param('id', new ParseUUIDPipe()) orderId: string,
    @Req() req: AuthenticatedRequest
  ) {
    const userId = req.session.userId;
    const order = await this.ordersService.getOrder(userId, orderId);

    if (!order) {
      throw new HttpException({ statusCode: 404, error: ErrorCodes.NOT_FOUND_RESOURCE.code }, 404);
    }

    return order;
  }

  /**
   * POST /api/orders/:id/cancel
   *
   * Cancels a DRAFT/PENDING order (T-09.12.03 order-creation seam).
   * Cancelling before payment restores the order's gift-code slot by
   * default; a CONFIRMED order must go through the payment lifecycle
   * and is not cancellable here. Idempotent for already-cancelled
   * orders.
   */
  @Post(':id/cancel')
  @HttpCode(200)
  @RateLimit({ namespace: 'orders:cancel:user', limit: 20, windowMs: 60_000 })
  @ApiOperation({
    summary: 'Cancel an order (restores its gift-code slot before payment)',
  })
  @ApiBody({ required: false, schema: { type: 'object', additionalProperties: false } })
  @ApiResponse({ status: 200, description: 'Order cancelled.' })
  @ApiResponse({ status: 400, description: 'Invalid order ID or unexpected request body' })
  @ApiResponse({ status: 404, description: 'Order not found' })
  async cancelOrder(
    @Param('id', new ParseUUIDPipe()) orderId: string,
    @Req() req: AuthenticatedRequest,
    @Body() body?: unknown
  ) {
    assertEmptyCommandBody(body);
    const order = await this.ordersService.cancelOrder(req.session, orderId, req.ip ?? 'unknown');
    if (!order) {
      throw new HttpException({ statusCode: 404, error: ErrorCodes.NOT_FOUND_RESOURCE.code }, 404);
    }
    return order;
  }
}
