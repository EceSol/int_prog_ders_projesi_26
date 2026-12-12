import { createThemeSchema } from '@gamejam/shared';
import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiParam, ApiTags } from '@nestjs/swagger';
import { createZodDto } from 'nestjs-zod';
import {
  type Actor,
  CurrentActor,
  CurrentEvent,
  EventAccess,
  type EventContext,
} from '../../common/access/access.js';
import { EventThemeService } from './event-theme.service.js';

class CreateThemeDto extends createZodDto(createThemeSchema) {}

@ApiTags('Etkinlik teması')
@Controller('events/:eventId/themes')
@ApiParam({ name: 'eventId', format: 'uuid' })
export class EventThemeController {
  constructor(private readonly themes: EventThemeService) {}

  @Get()
  @EventAccess('organizer')
  list(@CurrentEvent() event: EventContext) {
    return this.themes.list(event);
  }

  /** Yeni sürüm açar ve geçerli yapar; eski sürümler olduğu gibi kalır. */
  @Post()
  @EventAccess('organizer')
  create(@CurrentActor() actor: Actor, @CurrentEvent() event: EventContext, @Body() body: CreateThemeDto) {
    return this.themes.create(actor, event, body);
  }

  @Post(':themeId/activate')
  @EventAccess('organizer')
  @HttpCode(204)
  activate(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('themeId', ParseUUIDPipe) themeId: string,
  ) {
    return this.themes.activate(actor, event, themeId);
  }
}
