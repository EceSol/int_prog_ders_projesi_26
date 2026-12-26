import { activateCriteriaSetSchema, createCriteriaSetSchema, replaceCriteriaSchema } from '@gamejam/shared';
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
import { JuryCriteriaService } from './jury-criteria.service.js';

class CreateCriteriaSetDto extends createZodDto(createCriteriaSetSchema) {}
class ReplaceCriteriaDto extends createZodDto(replaceCriteriaSchema) {}
class ActivateCriteriaSetDto extends createZodDto(activateCriteriaSetSchema) {}

/** Jüri değerlendirme ölçütleri: sürümlü kümeler. Yalnızca organizatör. */
@ApiTags('Jüri')
@ApiParam({ name: 'eventId', format: 'uuid' })
@Controller('events/:eventId/jury/criteria-sets')
export class JuryCriteriaController {
  constructor(private readonly criteria: JuryCriteriaService) {}

  @Get()
  @EventAccess('organizer')
  list(@CurrentEvent() event: EventContext) {
    return this.criteria.list(event);
  }

  @Post()
  @EventAccess('organizer')
  create(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Body() body: CreateCriteriaSetDto,
  ) {
    return this.criteria.create(actor, event, body);
  }

  @Put(':setId/criteria')
  @EventAccess('organizer')
  @HttpCode(200)
  replace(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('setId', ParseUUIDPipe) setId: string,
    @Body() body: ReplaceCriteriaDto,
  ) {
    return this.criteria.replace(actor, event, setId, body);
  }

  @Post(':setId/activate')
  @EventAccess('organizer')
  @HttpCode(200)
  activate(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('setId', ParseUUIDPipe) setId: string,
    @Body() body: ActivateCriteriaSetDto,
  ) {
    return this.criteria.activate(actor, event, setId, body);
  }
}
