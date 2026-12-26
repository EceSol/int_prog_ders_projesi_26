import { juryEvaluationSchema } from '@gamejam/shared';
import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { ApiParam, ApiTags } from '@nestjs/swagger';
import { createZodDto } from 'nestjs-zod';
import {
  type Actor,
  CurrentActor,
  CurrentEvent,
  EventAccess,
  type EventContext,
} from '../../common/access/access.js';
import { JuryEvaluationsService } from './jury-evaluations.service.js';

class JuryEvaluationDto extends createZodDto(juryEvaluationSchema) {}

/**
 * Jüri üyesinin kendi değerlendirmeleri. Kaba kontrol (jüri rolü) burada; "kimin değerlendirmesi" kontrolü
 * serviste: başkasının değerlendirmesi "bulunamadı" döner (kabul testi 14).
 */
@ApiTags('Jüri')
@ApiParam({ name: 'eventId', format: 'uuid' })
@Controller('events/:eventId/jury/mine')
export class JuryEvaluationsController {
  constructor(private readonly evaluations: JuryEvaluationsService) {}

  @Get()
  @EventAccess('jury')
  list(@CurrentActor() actor: Actor, @CurrentEvent() event: EventContext) {
    return this.evaluations.listMine(actor, event);
  }

  @Get(':evaluationId')
  @EventAccess('jury')
  get(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('evaluationId', ParseUUIDPipe) evaluationId: string,
  ) {
    return this.evaluations.getMine(actor, event, evaluationId);
  }

  @Put(':evaluationId/scores')
  @EventAccess('jury')
  @HttpCode(204)
  saveDraft(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('evaluationId', ParseUUIDPipe) evaluationId: string,
    @Body() body: JuryEvaluationDto,
  ) {
    return this.evaluations.saveDraft(actor, event, evaluationId, body);
  }

  @Post(':evaluationId/submit')
  @EventAccess('jury')
  @HttpCode(204)
  submit(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('evaluationId', ParseUUIDPipe) evaluationId: string,
    @Body() body: JuryEvaluationDto,
  ) {
    return this.evaluations.submit(actor, event, evaluationId, body);
  }
}
