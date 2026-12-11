import {
  archiveEventSchema,
  createEventSchema,
  inviteStaffSchema,
  pageQuerySchema,
  revokeRoleSchema,
  updateEventSchema,
} from '@gamejam/shared';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiParam, ApiTags } from '@nestjs/swagger';
import { createZodDto } from 'nestjs-zod';
import {
  type Actor,
  AdminOnly,
  CurrentActor,
  CurrentEvent,
  EventAccess,
  type EventContext,
  Public,
} from '../../common/access/access.js';
import { EventLifecycleService } from './event-lifecycle.service.js';
import { EventStaffService } from './event-staff.service.js';
import { EventsService } from './events.service.js';

class PageQueryDto extends createZodDto(pageQuerySchema) {}
class CreateEventDto extends createZodDto(createEventSchema) {}
class UpdateEventDto extends createZodDto(updateEventSchema) {}
class ArchiveEventDto extends createZodDto(archiveEventSchema) {}
class InviteStaffDto extends createZodDto(inviteStaffSchema) {}
class RevokeRoleDto extends createZodDto(revokeRoleSchema) {}

@ApiTags('Etkinlik')
@Controller('events')
export class EventsController {
  constructor(
    private readonly events: EventsService,
    private readonly lifecycle: EventLifecycleService,
    private readonly staff: EventStaffService,
  ) {}

  @Get()
  @Public()
  listPublic(@Query() query: PageQueryDto) {
    return this.events.listPublic(query);
  }

  @Post()
  @AdminOnly()
  create(@CurrentActor() actor: Actor, @Body() body: CreateEventDto) {
    return this.events.create(actor, body);
  }

  /** Panelin etkinlik çerçevesi: adı, durumu, kişinin bu etkinlikteki rolleri ve aşama tarihleri. */
  @Get(':eventId')
  @EventAccess('organizer', 'instructor', 'assistant', 'jury', 'participant')
  @ApiParam({ name: 'eventId', format: 'uuid' })
  getForPanel(@CurrentActor() actor: Actor, @CurrentEvent() event: EventContext) {
    return this.events.getForPanel(actor, event);
  }

  @Patch(':eventId')
  @EventAccess('organizer')
  @ApiParam({ name: 'eventId', format: 'uuid' })
  @HttpCode(204)
  update(@CurrentActor() actor: Actor, @CurrentEvent() event: EventContext, @Body() body: UpdateEventDto) {
    return this.lifecycle.update(actor, event, body);
  }

  @Post(':eventId/publish')
  @EventAccess('organizer')
  @ApiParam({ name: 'eventId', format: 'uuid' })
  @HttpCode(204)
  publish(@CurrentActor() actor: Actor, @CurrentEvent() event: EventContext) {
    return this.lifecycle.publish(actor, event);
  }

  @Post(':eventId/archive')
  @EventAccess('organizer')
  @ApiParam({ name: 'eventId', format: 'uuid' })
  @HttpCode(204)
  archive(@CurrentActor() actor: Actor, @CurrentEvent() event: EventContext, @Body() body: ArchiveEventDto) {
    return this.lifecycle.archive(actor, event, body.reason);
  }

  @Get(':eventId/staff')
  @EventAccess('organizer')
  @ApiParam({ name: 'eventId', format: 'uuid' })
  listStaff(@CurrentEvent() event: EventContext) {
    return this.staff.list(event);
  }

  @Post(':eventId/staff')
  @EventAccess('organizer')
  @ApiParam({ name: 'eventId', format: 'uuid' })
  inviteStaff(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Body() body: InviteStaffDto,
  ) {
    return this.staff.invite(actor, event, body);
  }

  @Delete(':eventId/staff/:roleId')
  @EventAccess('organizer')
  @ApiParam({ name: 'eventId', format: 'uuid' })
  @HttpCode(204)
  revokeStaff(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('roleId', ParseUUIDPipe) roleId: string,
    @Body() body: RevokeRoleDto,
  ) {
    return this.staff.revoke(actor, event, roleId, body.reason);
  }

  @Get(':eventId/audit-logs')
  @EventAccess('organizer')
  @ApiParam({ name: 'eventId', format: 'uuid' })
  listAuditLogs(@CurrentEvent() event: EventContext, @Query() query: PageQueryDto) {
    return this.events.listAuditLogs(event, query);
  }
}
