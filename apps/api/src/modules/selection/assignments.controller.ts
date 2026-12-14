import {
  assignmentQuerySchema,
  evaluationDraftSchema,
  manualAssignSchema,
  recuseSchema,
} from '@gamejam/shared';
import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { ApiParam, ApiTags } from '@nestjs/swagger';
import { createZodDto } from 'nestjs-zod';
import {
  type Actor,
  CurrentActor,
  CurrentEvent,
  EventAccess,
  type EventContext,
} from '../../common/access/access.js';
import { AssignmentsService } from './assignments.service.js';
import { EvaluationsService } from './evaluations.service.js';

class ManualAssignDto extends createZodDto(manualAssignSchema) {}
class AssignmentQueryDto extends createZodDto(assignmentQuerySchema) {}
class EvaluationDraftDto extends createZodDto(evaluationDraftSchema) {}
class RecuseDto extends createZodDto(recuseSchema) {}

/**
 * Değerlendirici atama ve puanlama. Hepsi organizatör uçlarıdır; "kimin atamasına bakıyorsun" kontrolü serviste:
 * değerlendirici yalnızca kendi atamasını görür ve puanlar, başkasınınki "bulunamadı" döner.
 */
@ApiTags('Aday seçimi')
@ApiParam({ name: 'eventId', format: 'uuid' })
@Controller('events/:eventId')
export class AssignmentsController {
  constructor(
    private readonly assignments: AssignmentsService,
    private readonly evaluations: EvaluationsService,
  ) {}

  @Get('selection/overview')
  @EventAccess('organizer')
  overview(@CurrentEvent() event: EventContext) {
    return this.assignments.overview(event);
  }

  @Post('assignments/auto')
  @EventAccess('organizer')
  @HttpCode(200)
  autoAssign(@CurrentActor() actor: Actor, @CurrentEvent() event: EventContext) {
    return this.assignments.autoAssign(actor, event);
  }

  @Post('assignments')
  @EventAccess('organizer')
  assign(@CurrentActor() actor: Actor, @CurrentEvent() event: EventContext, @Body() body: ManualAssignDto) {
    return this.assignments.assignManual(actor, event, body);
  }

  /** Bu uç ':assignmentId' ucundan önce tanımlı olmalı. */
  @Get('assignments/mine')
  @EventAccess('organizer')
  listMine(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Query() query: AssignmentQueryDto,
  ) {
    return this.assignments.listMine(actor, event, query);
  }

  @Get('assignments/:assignmentId')
  @EventAccess('organizer')
  getMine(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('assignmentId', ParseUUIDPipe) assignmentId: string,
  ) {
    return this.assignments.getMine(actor, event, assignmentId);
  }

  @Put('assignments/:assignmentId/scores')
  @EventAccess('organizer')
  @HttpCode(204)
  saveDraft(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('assignmentId', ParseUUIDPipe) assignmentId: string,
    @Body() body: EvaluationDraftDto,
  ) {
    return this.evaluations.saveDraft(actor, event, assignmentId, body);
  }

  @Post('assignments/:assignmentId/submit')
  @EventAccess('organizer')
  @HttpCode(204)
  submit(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('assignmentId', ParseUUIDPipe) assignmentId: string,
    @Body() body: EvaluationDraftDto,
  ) {
    return this.evaluations.submit(actor, event, assignmentId, body);
  }

  @Post('assignments/:assignmentId/recuse')
  @EventAccess('organizer')
  @HttpCode(200)
  recuse(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('assignmentId', ParseUUIDPipe) assignmentId: string,
    @Body() body: RecuseDto,
  ) {
    return this.assignments.recuse(actor, event, assignmentId, body);
  }

  /** Öteki değerlendiricilerin puanları: yalnızca kendi puanını göndermiş değerlendiriciye açılır. */
  @Get('applications/:applicationId/evaluations')
  @EventAccess('organizer')
  listForApplication(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('applicationId', ParseUUIDPipe) applicationId: string,
  ) {
    return this.evaluations.listForApplication(actor, event, applicationId);
  }
}
