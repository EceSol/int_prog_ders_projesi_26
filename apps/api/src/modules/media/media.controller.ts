import {
  EVENT_ROLES,
  MEDIA_PHOTO_LIMIT,
  MEDIA_PHOTO_MAX_BYTES,
  mediaCommentSchema,
  mediaCreateSchema,
  mediaFeedQuerySchema,
  mediaModerationSchema,
  mediaPostSchema,
  mediaReasonSchema,
  pageQuerySchema,
  publicMediaQuerySchema,
  slugSchema,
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
  Res,
  StreamableFile,
  UploadedFiles,
  UseInterceptors,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { createZodDto, ZodValidationException } from 'nestjs-zod';
import {
  type Actor,
  CurrentActor,
  CurrentEvent,
  EventAccess,
  type EventContext,
  Public,
} from '../../common/access/access.js';
import { AppError, notFound } from '../../common/errors/app-error.js';
import type { UploadedFileData } from '../files/files.service.js';
import { MediaReadService } from './media-read.service.js';
import { MediaService } from './media.service.js';

class FeedQuery extends createZodDto(mediaFeedQuerySchema) {}
class PublicQuery extends createZodDto(publicMediaQuerySchema) {}
class ReportQuery extends createZodDto(pageQuerySchema) {}
class EditDto extends createZodDto(mediaPostSchema) {}
class CommentDto extends createZodDto(mediaCommentSchema) {}
class ReasonDto extends createZodDto(mediaReasonSchema) {}
class ModerateDto extends createZodDto(mediaModerationSchema) {}

function createInput(body: unknown) {
  if (body && typeof body === 'object' && 'data' in body) {
    try {
      if (typeof body.data !== 'string') throw new Error();
      body = JSON.parse(body.data) as unknown;
    } catch {
      throw new AppError('VALIDATION_FAILED', 'Gönderi bilgileri okunamadı.');
    }
  }
  const result = mediaCreateSchema.safeParse(body);
  if (!result.success) throw new ZodValidationException(result.error);
  return result.data;
}

function photoSize(size: string) {
  if (size !== 'small' && size !== 'medium') throw notFound('Fotoğraf');
  return size;
}

function photoResponse(stream: ConstructorParameters<typeof StreamableFile>[0], response: Response) {
  response.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  response.setHeader('Cache-Control', 'private, no-store');
  return new StreamableFile(stream, { type: 'image/webp' });
}

@ApiTags('Paylaşımlar')
@Controller('events/:eventId/media')
export class MediaController {
  constructor(
    private readonly media: MediaService,
    private readonly read: MediaReadService,
  ) {}

  @Get()
  @EventAccess(...EVENT_ROLES)
  feed(@CurrentActor() actor: Actor, @CurrentEvent() event: EventContext, @Query() query: FeedQuery) {
    return this.read.feed(actor, event, query);
  }

  @Get('options')
  @EventAccess(...EVENT_ROLES)
  options(@CurrentEvent() event: EventContext) {
    return this.read.options(event.id);
  }

  @Get('moderation')
  @EventAccess('organizer')
  moderation(@CurrentActor() actor: Actor, @CurrentEvent() event: EventContext, @Query() query: FeedQuery) {
    return this.read.feed(actor, event, query, true);
  }

  @Get('reports')
  @EventAccess('organizer')
  reports(@CurrentEvent() event: EventContext, @Query() query: ReportQuery) {
    return this.read.reports(event.id, query.page, query.pageSize);
  }

  @Get('wall')
  @EventAccess('organizer')
  wall(@CurrentEvent() event: EventContext) {
    return this.read.wall(event.id);
  }

  @Get('photos/:fileId/:size')
  @EventAccess(...EVENT_ROLES)
  async photo(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('fileId', ParseUUIDPipe) fileId: string,
    @Param('size') size: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    return photoResponse(await this.read.openPhoto(fileId, photoSize(size), { actor, event }), response);
  }

  @Post()
  @EventAccess(...EVENT_ROLES)
  @UseInterceptors(
    FilesInterceptor('photos', MEDIA_PHOTO_LIMIT, {
      defParamCharset: 'utf8',
      limits: {
        fileSize: MEDIA_PHOTO_MAX_BYTES,
        files: MEDIA_PHOTO_LIMIT,
        fields: 1,
        fieldSize: 24 * 1024,
        parts: MEDIA_PHOTO_LIMIT + 2,
      },
    }),
  )
  create(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Body() body: unknown,
    @UploadedFiles() uploads: UploadedFileData[] = [],
  ) {
    return this.media.create(actor, event, createInput(body), uploads);
  }

  @Patch(':id')
  @HttpCode(204)
  @EventAccess(...EVENT_ROLES)
  edit(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: EditDto,
  ) {
    return this.media.edit(actor, event.id, id, body);
  }

  @Delete(':id')
  @HttpCode(204)
  @EventAccess(...EVENT_ROLES)
  deletePost(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.media.deletePost(actor, event.id, id);
  }

  @Delete(':id/tag')
  @HttpCode(204)
  @EventAccess(...EVENT_ROLES)
  removeTag(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.media.removeTag(actor, event.id, id);
  }

  @Post(':id/like')
  @HttpCode(204)
  @EventAccess(...EVENT_ROLES)
  like(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.media.like(actor, event.id, id, true);
  }

  @Delete(':id/like')
  @HttpCode(204)
  @EventAccess(...EVENT_ROLES)
  unlike(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.media.like(actor, event.id, id, false);
  }

  @Post(':id/comments')
  @EventAccess(...EVENT_ROLES)
  comment(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: CommentDto,
  ) {
    return this.media.comment(actor, event.id, id, body.body);
  }

  @Delete(':id/comments/:commentId')
  @HttpCode(204)
  @EventAccess(...EVENT_ROLES)
  deleteComment(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('commentId', ParseUUIDPipe) commentId: string,
  ) {
    return this.media.deleteComment(actor, event, id, commentId);
  }

  @Post(':id/reports')
  @HttpCode(204)
  @EventAccess(...EVENT_ROLES)
  report(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ReasonDto,
  ) {
    return this.media.report(actor, event.id, id, body.reason);
  }

  @Post('reports/:id/close')
  @HttpCode(204)
  @EventAccess('organizer')
  closeReport(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ReasonDto,
  ) {
    return this.media.closeReport(actor, event.id, id, body.reason);
  }

  @Post(':id/moderate')
  @HttpCode(204)
  @EventAccess('organizer')
  moderate(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ModerateDto,
  ) {
    return this.media.moderate(actor, event.id, id, body);
  }
}

@ApiTags('Herkese açık paylaşımlar')
@Controller()
export class PublicMediaController {
  constructor(private readonly read: MediaReadService) {}

  @Get('public/events/:slug/media')
  @Public()
  event(@Param('slug') slug: string, @Query() query: ReportQuery) {
    if (!slugSchema.safeParse(slug).success) throw notFound('Etkinlik');
    return this.read.publicFeed({ ...query, event: slug }, false);
  }

  @Get('public/media/archive')
  @Public()
  archive(@Query() query: PublicQuery) {
    return this.read.publicFeed(query, true);
  }

  @Get('public/media/photos/:fileId/:size')
  @Public()
  async photo(
    @Param('fileId', ParseUUIDPipe) fileId: string,
    @Param('size') size: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    return photoResponse(await this.read.openPhoto(fileId, photoSize(size)), response);
  }
}
