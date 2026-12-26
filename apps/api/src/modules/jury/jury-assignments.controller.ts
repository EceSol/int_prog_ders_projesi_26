import { juryAssignSchema, juryReopenSchema } from '@gamejam/shared';
import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiParam, ApiTags } from '@nestjs/swagger';
import { createZodDto } from 'nestjs-zod';
import {
  type Actor,
  CurrentActor,
  CurrentEvent,
  EventAccess,
  type EventContext,
} from '../../common/access/access.js';
import { JuryAssignmentsService } from './jury-assignments.service.js';
import { JuryStandingService } from './jury-standing.service.js';

class JuryAssignDto extends createZodDto(juryAssignSchema) {}
class JuryReopenDto extends createZodDto(juryReopenSchema) {}

/** Jüri atama, ilerleme ve sıralama: organizatör uçları. */
@ApiTags('Jüri')
@ApiParam({ name: 'eventId', format: 'uuid' })
@Controller('events/:eventId/jury')
export class JuryAssignmentsController {
  constructor(
    private readonly assignments: JuryAssignmentsService,
    private readonly standing: JuryStandingService,
  ) {}

  @Get('overview')
  @EventAccess('organizer')
  overview(@CurrentEvent() event: EventContext) {
    return this.assignments.overview(event);
  }

  /** Puanlardan hesaplanan sıralama. Açıklanana kadar yalnızca organizatör görür. */
  @Get('ranking')
  @EventAccess('organizer')
  ranking(@CurrentEvent() event: EventContext) {
    return this.standing.ranking(event.id);
  }

  @Post('assignments')
  @EventAccess('organizer')
  assign(@CurrentActor() actor: Actor, @CurrentEvent() event: EventContext, @Body() body: JuryAssignDto) {
    return this.assignments.assign(actor, event, body);
  }

  @Post('assignments/auto')
  @EventAccess('organizer')
  @HttpCode(200)
  autoAssign(@CurrentActor() actor: Actor, @CurrentEvent() event: EventContext) {
    return this.assignments.autoAssign(actor, event);
  }

  /** Henüz gönderilmemiş atamayı kaldırır. */
  @Delete('evaluations/:evaluationId')
  @EventAccess('organizer')
  @HttpCode(204)
  remove(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('evaluationId', ParseUUIDPipe) evaluationId: string,
  ) {
    return this.assignments.remove(actor, event, evaluationId);
  }

  /** Gönderilmiş değerlendirmeyi gerekçeyle yeniden açar (denetim kaydına yazılır). */
  @Post('evaluations/:evaluationId/reopen')
  @EventAccess('organizer')
  @HttpCode(204)
  reopen(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('evaluationId', ParseUUIDPipe) evaluationId: string,
    @Body() body: JuryReopenDto,
  ) {
    return this.assignments.reopen(actor, event, evaluationId, body);
  }
}
