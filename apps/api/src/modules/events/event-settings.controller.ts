import { CATEGORIES, updateQuotaSchema, updateSettingsSchema, updateStagesSchema } from '@gamejam/shared';
import { Body, Controller, Get, HttpCode, Param, ParseEnumPipe, Patch, Put } from '@nestjs/common';
import { ApiParam, ApiTags } from '@nestjs/swagger';
import { createZodDto } from 'nestjs-zod';
import {
  type Actor,
  CurrentActor,
  CurrentEvent,
  EventAccess,
  type EventContext,
} from '../../common/access/access.js';
import { EventScheduleService } from './event-schedule.service.js';

class UpdateStagesDto extends createZodDto(updateStagesSchema) {}
class UpdateQuotaDto extends createZodDto(updateQuotaSchema) {}
class UpdateSettingsDto extends createZodDto(updateSettingsSchema) {}

const CATEGORY_ENUM = Object.fromEntries(CATEGORIES.map((category) => [category, category]));

/** Ayarlar bölümü: takvim, kontenjan ve kurallar. Hepsi yalnızca organizatöre açıktır. */
@ApiTags('Etkinlik ayarları')
@Controller('events/:eventId')
@ApiParam({ name: 'eventId', format: 'uuid' })
export class EventSettingsController {
  constructor(private readonly schedule: EventScheduleService) {}

  @Get('settings-overview')
  @EventAccess('organizer')
  overview(@CurrentEvent() event: EventContext) {
    return this.schedule.overview(event);
  }

  @Put('stages')
  @EventAccess('organizer')
  @HttpCode(204)
  updateStages(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Body() body: UpdateStagesDto,
  ) {
    return this.schedule.updateStages(actor, event, body);
  }

  @Put('quotas/:category')
  @EventAccess('organizer')
  @HttpCode(204)
  updateQuota(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('category', new ParseEnumPipe(CATEGORY_ENUM)) category: (typeof CATEGORIES)[number],
    @Body() body: UpdateQuotaDto,
  ) {
    return this.schedule.updateQuota(actor, event, category, body);
  }

  @Patch('settings')
  @EventAccess('organizer')
  @HttpCode(204)
  updateSettings(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Body() body: UpdateSettingsDto,
  ) {
    return this.schedule.updateSettings(actor, event, body);
  }
}
