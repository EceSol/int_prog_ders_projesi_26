import {
  claimTicketSchema,
  devlogInputSchema,
  pageQuerySchema,
  resolveTicketSchema,
  SUPPORT_STAFF_ROLES,
  taskInputSchema,
  ticketInputSchema,
  updateTaskSchema,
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
import { createZodDto } from 'nestjs-zod';
import {
  type Actor,
  CurrentActor,
  CurrentEvent,
  EventAccess,
  type EventContext,
} from '../../common/access/access.js';
import { SupportTicketsService } from './support-tickets.service.js';
import { WorkspaceEntriesService } from './workspace-entries.service.js';

class TaskDto extends createZodDto(taskInputSchema) {}
class UpdateTaskDto extends createZodDto(updateTaskSchema) {}
class DevlogDto extends createZodDto(devlogInputSchema) {}
class PageDto extends createZodDto(pageQuerySchema) {}
class TicketDto extends createZodDto(ticketInputSchema) {}
class ClaimDto extends createZodDto(claimTicketSchema) {}
class ResolveDto extends createZodDto(resolveTicketSchema) {}

@Controller('events/:eventId/my/team')
export class MyWorkspaceEntriesController {
  constructor(
    private readonly entries: WorkspaceEntriesService,
    private readonly tickets: SupportTicketsService,
  ) {}

  @Get('tasks')
  @EventAccess('participant')
  tasks(@CurrentActor() actor: Actor, @CurrentEvent() event: EventContext) {
    return this.entries.tasks(actor, event);
  }

  @Post('tasks')
  @EventAccess('participant')
  createTask(@CurrentActor() actor: Actor, @CurrentEvent() event: EventContext, @Body() body: TaskDto) {
    return this.entries.createTask(actor, event, body);
  }

  @Patch('tasks/:id')
  @EventAccess('participant')
  @HttpCode(204)
  updateTask(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateTaskDto,
  ) {
    return this.entries.updateTask(actor, event, id, body);
  }

  @Delete('tasks/:id')
  @EventAccess('participant')
  @HttpCode(204)
  deleteTask(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.entries.deleteTask(actor, event, id);
  }

  @Get('devlogs')
  @EventAccess('participant')
  logs(@CurrentActor() actor: Actor, @CurrentEvent() event: EventContext, @Query() query: PageDto) {
    return this.entries.logs(actor, event, query);
  }

  @Post('devlogs')
  @EventAccess('participant')
  createLog(@CurrentActor() actor: Actor, @CurrentEvent() event: EventContext, @Body() body: DevlogDto) {
    return this.entries.createLog(actor, event, body);
  }

  @Patch('devlogs/:id')
  @EventAccess('participant')
  @HttpCode(204)
  updateLog(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: DevlogDto,
  ) {
    return this.entries.changeLog(actor, event, id, body);
  }

  @Delete('devlogs/:id')
  @EventAccess('participant')
  @HttpCode(204)
  deleteLog(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.entries.changeLog(actor, event, id);
  }

  @Get('support-tickets')
  @EventAccess('participant')
  listTickets(@CurrentActor() actor: Actor, @CurrentEvent() event: EventContext) {
    return this.tickets.list(actor, event, false);
  }

  @Post('support-tickets')
  @EventAccess('participant')
  createTicket(@CurrentActor() actor: Actor, @CurrentEvent() event: EventContext, @Body() body: TicketDto) {
    return this.tickets.create(actor, event, body);
  }

  @Delete('support-tickets/:id')
  @EventAccess('participant')
  @HttpCode(204)
  withdraw(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.tickets.withdraw(actor, event, id);
  }
}

@Controller('events/:eventId')
export class StaffWorkspaceController {
  constructor(
    private readonly entries: WorkspaceEntriesService,
    private readonly tickets: SupportTicketsService,
  ) {}

  @Get('teams/:teamId/devlogs')
  @EventAccess('organizer')
  logs(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('teamId', ParseUUIDPipe) teamId: string,
    @Query() query: PageDto,
  ) {
    return this.entries.logs(actor, event, query, teamId);
  }

  @Get('support-tickets')
  @EventAccess(...SUPPORT_STAFF_ROLES)
  listTickets(@CurrentActor() actor: Actor, @CurrentEvent() event: EventContext) {
    return this.tickets.list(actor, event, true);
  }

  @Post('support-tickets/:id/claim')
  @EventAccess(...SUPPORT_STAFF_ROLES)
  @HttpCode(204)
  claim(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ClaimDto,
  ) {
    return this.tickets.claim(actor, event, id, body.expectedAssigneeId);
  }

  @Post('support-tickets/:id/resolve')
  @EventAccess(...SUPPORT_STAFF_ROLES)
  @HttpCode(204)
  resolve(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ResolveDto,
  ) {
    return this.tickets.resolve(actor, event, id, body.resolution);
  }
}
