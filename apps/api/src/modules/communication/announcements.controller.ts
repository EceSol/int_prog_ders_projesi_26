import { announcementSchema, EVENT_ROLES, slugSchema } from '@gamejam/shared';
import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { createZodDto } from 'nestjs-zod';
import {
  type Actor,
  CurrentActor,
  CurrentEvent,
  EventAccess,
  type EventContext,
  Public,
} from '../../common/access/access.js';
import { notFound } from '../../common/errors/app-error.js';
import { AnnouncementsService } from './announcements.service.js';

class AnnouncementDto extends createZodDto(announcementSchema) {}
@Controller('events/:eventId/announcements')
export class AnnouncementsController {
  constructor(private readonly notices: AnnouncementsService) {}
  @Get()
  @EventAccess(...EVENT_ROLES)
  list(@CurrentActor() actor: Actor, @CurrentEvent() event: EventContext) {
    return this.notices.list(actor, event);
  }
  @Post()
  @EventAccess('organizer')
  create(@CurrentActor() actor: Actor, @CurrentEvent() event: EventContext, @Body() body: AnnouncementDto) {
    return this.notices.create(actor, event, body);
  }
  @Delete(':id')
  @HttpCode(204)
  @EventAccess('organizer')
  cancel(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.notices.cancel(actor, event, id);
  }
  @Post('notifications/:id/read')
  @HttpCode(204)
  @EventAccess(...EVENT_ROLES)
  read(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.notices.markRead(actor, event, id);
  }
}

@Controller('public/events/:slug/announcements')
export class AnnouncementsPublicController {
  constructor(private readonly notices: AnnouncementsService) {}
  @Get()
  @Public()
  list(@Param('slug') slug: string) {
    if (!slugSchema.safeParse(slug).success) throw notFound('Etkinlik');
    return this.notices.publicList(slug);
  }
}
