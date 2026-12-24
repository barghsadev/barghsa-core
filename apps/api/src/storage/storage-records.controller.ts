import {
  Controller,
  Get,
  Post,
  Delete,
  Param,
  Body,
  HttpCode,
  HttpStatus,
  ConflictException,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiResponse } from '@nestjs/swagger';
import { SessionAuthGuard, type AuthenticatedRequest } from '../session/session.guard.js';
import { StepUpGuard, RequiresStepUp } from '../session/step-up.guard.js';
import { StorageAdminGuard } from './storage-admin.guard.js';
import { StorageRecordAdminService } from './storage-record-admin.service.js';
import { ApiEmptyCommandBody, assertEmptyCommandBody } from '../common/empty-command-body.js';

@Controller('api/admin/storage/records')
@UseGuards(SessionAuthGuard, StorageAdminGuard)
export class StorageRecordsController {
  constructor(private readonly records: StorageRecordAdminService) {}
  @Get(':key')
  getRecord(@Param('key') key: string, @Req() req: AuthenticatedRequest) {
    return this.records.get(key, req.session);
  }

  @Post(':key/sign')
  @UseGuards(StepUpGuard)
  @RequiresStepUp()
  @HttpCode(HttpStatus.OK)
  @ApiEmptyCommandBody()
  async signRecord(
    @Param('key') key: string,
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest
  ) {
    assertEmptyCommandBody(body);
    return (await this.records.mutate(key, 'sign', req.session, req.ip ?? 'unknown')).record;
  }

  @ApiEmptyCommandBody()
  @Delete(':key')
  @UseGuards(StepUpGuard)
  @RequiresStepUp()
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiResponse({ status: 204, description: 'Storage record removed from active use' })
  @ApiResponse({ status: 400, description: 'Invalid record key or unexpected body' })
  async deleteRecord(
    @Param('key') key: string,
    @Req() req: AuthenticatedRequest,
    @Body() body?: unknown
  ) {
    assertEmptyCommandBody(body);
    const result = await this.records.mutate(key, 'remove', req.session, req.ip ?? 'unknown');
    if (result.retained && !result.alreadyRemoved)
      throw new ConflictException(
        'The record was removed from active use; its signed file is retained.'
      );
  }
}
