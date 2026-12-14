import {
  actualMinutesSchema,
  adjustEarningSchema,
  approveEarningSchema,
  payEarningSchema,
  rateInputSchema,
} from '@gamejam/shared';
import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Res } from '@nestjs/common';
import { ApiParam, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { createZodDto } from 'nestjs-zod';
import {
  type Actor,
  CurrentActor,
  CurrentEvent,
  EventAccess,
  type EventContext,
} from '../../common/access/access.js';
import { EarningsService } from './earnings.service.js';

class ActualMinutesDto extends createZodDto(actualMinutesSchema) {}
class ApproveDto extends createZodDto(approveEarningSchema) {}
class AdjustDto extends createZodDto(adjustEarningSchema) {}
class PayDto extends createZodDto(payEarningSchema) {}
class RateDto extends createZodDto(rateInputSchema) {}

/** Hakediş. Eğitmen ve yardımcı yalnızca kendi satırını görür; yazma işlerinin hepsi organizatöre aittir. */
@ApiTags('Hakediş')
@Controller('events/:eventId')
@ApiParam({ name: 'eventId', format: 'uuid' })
export class EarningsController {
  constructor(private readonly earnings: EarningsService) {}

  @Get('earnings')
  @EventAccess('organizer', 'instructor', 'assistant')
  list(@CurrentActor() actor: Actor, @CurrentEvent() event: EventContext) {
    return this.earnings.list(actor, event);
  }

  /** Sabit yol, ":earningId" yolundan önce tanımlı: "export.csv" kimlik sanılmasın. */
  @Get('earnings/export.csv')
  @EventAccess('organizer')
  async exportCsv(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Res({ passthrough: true }) response: Response,
  ) {
    const csv = await this.earnings.exportCsv(actor, event);
    response.setHeader('Content-Type', 'text/csv; charset=utf-8');
    response.setHeader('Content-Disposition', 'attachment; filename="hakedis.csv"');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    return csv;
  }

  @Get('earnings/:earningId')
  @EventAccess('organizer', 'instructor', 'assistant')
  get(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('earningId', ParseUUIDPipe) earningId: string,
  ) {
    return this.earnings.get(actor, event, earningId);
  }

  @Post('earnings/:earningId/actual')
  @HttpCode(200)
  @EventAccess('organizer')
  setActual(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('earningId', ParseUUIDPipe) earningId: string,
    @Body() body: ActualMinutesDto,
  ) {
    return this.earnings.setActual(actor, event, earningId, body);
  }

  @Post('earnings/:earningId/approve')
  @HttpCode(200)
  @EventAccess('organizer')
  approve(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('earningId', ParseUUIDPipe) earningId: string,
    @Body() body: ApproveDto,
  ) {
    return this.earnings.approve(actor, event, earningId, body);
  }

  @Post('earnings/:earningId/adjust')
  @HttpCode(200)
  @EventAccess('organizer')
  adjust(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('earningId', ParseUUIDPipe) earningId: string,
    @Body() body: AdjustDto,
  ) {
    return this.earnings.adjust(actor, event, earningId, body);
  }

  @Post('earnings/:earningId/pay')
  @HttpCode(200)
  @EventAccess('organizer')
  pay(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('earningId', ParseUUIDPipe) earningId: string,
    @Body() body: PayDto,
  ) {
    return this.earnings.pay(actor, event, earningId, body);
  }

  @Get('rates')
  @EventAccess('organizer')
  listRates(@CurrentEvent() event: EventContext) {
    return this.earnings.listRates(event);
  }

  @Post('rates')
  @EventAccess('organizer')
  createRate(@CurrentActor() actor: Actor, @CurrentEvent() event: EventContext, @Body() body: RateDto) {
    return this.earnings.createRate(actor, event, body);
  }

  @Post('rates/:rateId/retire')
  @HttpCode(204)
  @EventAccess('organizer')
  retireRate(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('rateId', ParseUUIDPipe) rateId: string,
  ) {
    return this.earnings.retireRate(actor, event, rateId);
  }
}
