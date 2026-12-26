import {
  createDeadlineExtensionSchema,
  updateJamScheduleSchema,
  updateJamThemeSchema,
} from '@gamejam/shared';
import { Body, Controller, Get, Post, Put } from '@nestjs/common';
import { ApiParam, ApiTags } from '@nestjs/swagger';
import { createZodDto } from 'nestjs-zod';
import {
  type Actor,
  CurrentActor,
  CurrentEvent,
  EventAccess,
  type EventContext,
} from '../../common/access/access.js';
import { JamService } from './jam.service.js';

class UpdateJamScheduleDto extends createZodDto(updateJamScheduleSchema) {}
class UpdateJamThemeDto extends createZodDto(updateJamThemeSchema) {}
class CreateDeadlineExtensionDto extends createZodDto(createDeadlineExtensionSchema) {}

/** Jam takvimi, süre uzatma ve teslim takibi. */
@ApiTags('Jam')
@Controller('events/:eventId/jam')
@ApiParam({ name: 'eventId', format: 'uuid' })
export class JamController {
  constructor(private readonly jam: JamService) {}

  @Get()
  @EventAccess('organizer', 'participant')
  overview(@CurrentActor() actor: Actor, @CurrentEvent() event: EventContext) {
    return this.jam.overview(actor, event);
  }

  @Get('theme')
  @EventAccess('organizer', 'participant')
  theme(@CurrentActor() actor: Actor, @CurrentEvent() event: EventContext) {
    return this.jam.theme(actor, event);
  }

  @Put('theme')
  @EventAccess('organizer')
  updateTheme(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Body() body: UpdateJamThemeDto,
  ) {
    return this.jam.updateTheme(actor, event.id, body);
  }

  @Put('schedule')
  @EventAccess('organizer')
  updateSchedule(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Body() body: UpdateJamScheduleDto,
  ) {
    return this.jam.updateSchedule(actor, event.id, body);
  }

  @Post('extensions')
  @EventAccess('organizer')
  createExtension(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Body() body: CreateDeadlineExtensionDto,
  ) {
    return this.jam.createExtension(actor, event.id, body);
  }

  @Get('submissions')
  @EventAccess('organizer')
  submissions(@CurrentEvent() event: EventContext) {
    return this.jam.submissions(event.id);
  }
}
