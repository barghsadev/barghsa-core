import { HttpException } from '@nestjs/common';
import { ErrorCodes } from '@barghsa/shared/errors';
import { z } from 'zod';
import { ApiZodBody } from '../openapi/zod-body.decorator.js';

const emptyCommand = z.strictObject({}).optional();

export function ApiEmptyCommandBody(): MethodDecorator {
  return ApiZodBody(emptyCommand.unwrap(), { required: false });
}

export function assertEmptyCommandBody(body: unknown): void {
  if (!emptyCommand.safeParse(body).success)
    throw new HttpException({ error: ErrorCodes.VALIDATION_INPUT_INVALID.code }, 400);
}
