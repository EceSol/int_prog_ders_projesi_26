import { createSelectionListSchema, finalizeListSchema, moveEntrySchema } from '@gamejam/shared';
import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Res } from '@nestjs/common';
import { ApiParam, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { createZodDto } from 'nestjs-zod';
import {
  type Actor,
  CurrentActor,
  CurrentEvent,
  EventAccess,
  type EventContext,
} from '../../common/access/access.js';
import { SelectionListsService } from './selection-lists.service.js';

class CreateListDto extends createZodDto(createSelectionListSchema) {}
class MoveEntryDto extends createZodDto(moveEntrySchema) {}
class FinalizeListDto extends createZodDto(finalizeListSchema) {}

/** Asil/yedek listesi: oluşturma, elle değişiklik, kesinleştirme, dışa aktarma. Yalnızca organizatör. */
@ApiTags('Aday seçimi')
@ApiParam({ name: 'eventId', format: 'uuid' })
@Controller('events/:eventId/selection-lists')
export class SelectionListsController {
  constructor(private readonly lists: SelectionListsService) {}

  @Post()
  @EventAccess('organizer')
  create(@CurrentActor() actor: Actor, @CurrentEvent() event: EventContext, @Body() body: CreateListDto) {
    return this.lists.create(actor, event, body);
  }

  @Get()
  @EventAccess('organizer')
  list(@CurrentEvent() event: EventContext) {
    return this.lists.list(event);
  }

  @Get(':listId')
  @EventAccess('organizer')
  detail(@CurrentEvent() event: EventContext, @Param('listId', ParseUUIDPipe) listId: string) {
    return this.lists.detail(event, listId);
  }

  @Patch(':listId/entries/:entryId')
  @EventAccess('organizer')
  @HttpCode(204)
  moveEntry(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('listId', ParseUUIDPipe) listId: string,
    @Param('entryId', ParseUUIDPipe) entryId: string,
    @Body() body: MoveEntryDto,
  ) {
    return this.lists.moveEntry(actor, event, listId, entryId, body);
  }

  @Post(':listId/finalize')
  @EventAccess('organizer')
  @HttpCode(200)
  finalize(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('listId', ParseUUIDPipe) listId: string,
    @Body() body: FinalizeListDto,
  ) {
    return this.lists.finalize(actor, event, listId, body);
  }

  /** CSV indirme: Excel'de Türkçe karakterler düzgün açılır, formül olarak yorumlanabilecek hücreler etkisizleştirilir. */
  @Get(':listId/export')
  @EventAccess('organizer')
  async export(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('listId', ParseUUIDPipe) listId: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    const { filename, content } = await this.lists.exportCsv(actor, event, listId);
    response.setHeader('Content-Type', 'text/csv; charset=utf-8');
    response.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    response.setHeader('Cache-Control', 'no-store');
    return content;
  }
}
