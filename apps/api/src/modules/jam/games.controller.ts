import { publishGameSchema, saveGameSchema, submitLinkVersionSchema } from '@gamejam/shared';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  UploadedFile,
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
import { FileUpload } from '../files/upload.js';
import type { UploadedFileData } from '../files/files.service.js';
import { GamesReadService } from './games-read.service.js';
import { GamesService } from './games.service.js';

class SaveGameDto extends createZodDto(saveGameSchema) {}
class SubmitLinkVersionDto extends createZodDto(submitLinkVersionSchema) {}
class PublishGameDto extends createZodDto(publishGameSchema) {}

/**
 * Takımın oyunu (katılımcı) ve organizatörün oyun ekranı. Katılımcı uçları adreste takım kimliği taşımaz:
 * takım, istek sahibinin etkin üyeliğinden okunur, bu yüzden başkasının takımına yazmak için bir kimlik yoktur.
 */
@ApiTags('Oyun teslimi')
@Controller('events/:eventId')
@ApiParam({ name: 'eventId', format: 'uuid' })
export class GamesController {
  constructor(
    private readonly games: GamesService,
    private readonly read: GamesReadService,
  ) {}

  @Get('game')
  @EventAccess('participant')
  mine(@CurrentActor() actor: Actor, @CurrentEvent() event: EventContext) {
    return this.read.teamGame(actor, event.id);
  }

  @Put('game')
  @EventAccess('participant')
  save(@CurrentActor() actor: Actor, @CurrentEvent() event: EventContext, @Body() body: SaveGameDto) {
    return this.games.save(actor, event.id, body);
  }

  @Post('game/screenshots')
  @EventAccess('participant')
  @FileUpload('game_image')
  addScreenshot(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @UploadedFile() upload: UploadedFileData | undefined,
  ) {
    return this.games.addScreenshot(actor, event.id, upload);
  }

  @Delete('game/screenshots/:fileId')
  @EventAccess('participant')
  removeScreenshot(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('fileId', ParseUUIDPipe) fileId: string,
  ) {
    return this.games.removeScreenshot(actor, event.id, fileId);
  }

  /** HTML5 oyun zip'i. Taranır, temizse worker açar; sürüm o zamana kadar "işleniyor" görünür. */
  @Post('game/versions/html5')
  @EventAccess('participant')
  @FileUpload('game_build')
  submitBuild(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @UploadedFile() upload: UploadedFileData | undefined,
  ) {
    return this.games.submitBuild(actor, event.id, upload);
  }

  @Post('game/versions/link')
  @EventAccess('participant')
  submitLink(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Body() body: SubmitLinkVersionDto,
  ) {
    return this.games.submitLink(actor, event.id, body);
  }

  @Post('game/versions/:versionId/final')
  @HttpCode(200)
  @EventAccess('participant')
  finalize(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('versionId', ParseUUIDPipe) versionId: string,
  ) {
    return this.games.finalize(actor, event.id, versionId);
  }

  @Get('games/:gameId')
  @EventAccess('organizer')
  detail(@CurrentEvent() event: EventContext, @Param('gameId', ParseUUIDPipe) gameId: string) {
    return this.read.organizerGame(event.id, gameId);
  }

  @Post('games/:gameId/publish')
  @HttpCode(200)
  @EventAccess('organizer')
  publish(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('gameId', ParseUUIDPipe) gameId: string,
    @Body() body: PublishGameDto,
  ) {
    return this.games.publish(actor, event.id, gameId, body.versionId);
  }

  @Post('games/:gameId/unpublish')
  @HttpCode(200)
  @EventAccess('organizer')
  unpublish(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('gameId', ParseUUIDPipe) gameId: string,
  ) {
    return this.games.unpublish(actor, event.id, gameId);
  }
}
