import {
  creativeInputTypeSchema,
  reorderSchema,
  saveCreativeInputsSchema,
  updateCreativeInputTypeSchema,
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
  Put,
} from '@nestjs/common';
import { ApiParam, ApiTags } from '@nestjs/swagger';
import { createZodDto } from 'nestjs-zod';
import {
  type Actor,
  CurrentActor,
  CurrentEvent,
  EventAccess,
  type EventContext,
} from '../../common/access/access.js';
import { CreativeInputsService } from './creative-inputs.service.js';

class CreativeInputTypeDto extends createZodDto(creativeInputTypeSchema) {}
class UpdateCreativeInputTypeDto extends createZodDto(updateCreativeInputTypeSchema) {}
class ReorderDto extends createZodDto(reorderSchema) {}
class SaveCreativeInputsDto extends createZodDto(saveCreativeInputsSchema) {}

/** Organizatör: girdi türleri, son tarih ve kimin neyi eksik bıraktığı. Hepsi yalnızca organizatöre açıktır. */
@ApiTags('Yaratıcı girdi')
@Controller('events/:eventId/creative-inputs')
@ApiParam({ name: 'eventId', format: 'uuid' })
export class CreativeInputsController {
  constructor(private readonly inputs: CreativeInputsService) {}

  @Get()
  @EventAccess('organizer')
  overview(@CurrentEvent() event: EventContext) {
    return this.inputs.overview(event);
  }

  @Post('types')
  @EventAccess('organizer')
  createType(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Body() body: CreativeInputTypeDto,
  ) {
    return this.inputs.createType(actor, event, body);
  }

  /** Türü hiç olmayan etkinliğe varsayılanları (2 kavram, 2 renk, 1 cümle) ekler. */
  @Post('types/defaults')
  @EventAccess('organizer')
  @HttpCode(204)
  createDefaults(@CurrentActor() actor: Actor, @CurrentEvent() event: EventContext) {
    return this.inputs.createDefaults(actor, event);
  }

  /** "order" bir tür kimliği değildir; kimlik alan yollardan önce tanımlanır. */
  @Put('types/order')
  @EventAccess('organizer')
  @HttpCode(204)
  reorderTypes(@CurrentActor() actor: Actor, @CurrentEvent() event: EventContext, @Body() body: ReorderDto) {
    return this.inputs.reorderTypes(actor, event, body.ids);
  }

  @Patch('types/:typeId')
  @EventAccess('organizer')
  @HttpCode(204)
  updateType(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('typeId', ParseUUIDPipe) typeId: string,
    @Body() body: UpdateCreativeInputTypeDto,
  ) {
    return this.inputs.updateType(actor, event, typeId, body);
  }

  @Delete('types/:typeId')
  @EventAccess('organizer')
  @HttpCode(204)
  deleteType(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('typeId', ParseUUIDPipe) typeId: string,
  ) {
    return this.inputs.deleteType(actor, event, typeId);
  }
}

/** Katılımcı: yalnızca kendi girdileri. Başkasının girdisi bu uçlardan hiçbir zaman dönmez. */
@ApiTags('Yaratıcı girdi')
@Controller('events/:eventId/my/creative-inputs')
@ApiParam({ name: 'eventId', format: 'uuid' })
export class MyCreativeInputsController {
  constructor(private readonly inputs: CreativeInputsService) {}

  @Get()
  @EventAccess('participant')
  mine(@CurrentActor() actor: Actor, @CurrentEvent() event: EventContext) {
    return this.inputs.mine(actor, event);
  }

  @Put()
  @EventAccess('participant')
  save(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Body() body: SaveCreativeInputsDto,
  ) {
    return this.inputs.save(actor, event, body);
  }
}
