import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Res,
  StreamableFile,
  UploadedFile,
} from '@nestjs/common';
import { ApiParam, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import {
  type Actor,
  ApplicantAccess,
  CurrentActor,
  CurrentEvent,
  EventAccess,
  type EventContext,
  Public,
} from '../../common/access/access.js';
import { lockEventForWrite } from '../events/event-lock.js';
import { FilesService, type UploadedFileData } from './files.service.js';
import { FileUpload } from './upload.js';

/** İndirilen dosya sayfa olarak açılmaz, betik çalıştıramaz, türü tahmin edilmez. */
function protect(response: Response) {
  response.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
}

/** Türkçe karakterli ad için RFC 6266: ASCII yedeği + UTF-8 adı. */
function attachment(name: string) {
  const ascii = name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}

@ApiTags('Dosya')
@Controller()
export class FilesController {
  constructor(private readonly files: FilesService) {}

  /** Sahibi (başvuru oturumuyla da) ya da etkinliğin organizatörü indirir; ötekiler 404 alır. */
  @Get('files/:fileId')
  @ApplicantAccess()
  async download(
    @CurrentActor() actor: Actor,
    @Param('fileId', ParseUUIDPipe) fileId: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    const file = await this.files.open(actor, fileId);
    protect(response);
    response.setHeader('Cache-Control', 'private, no-store');
    return new StreamableFile(file.stream, {
      type: file.mimeType,
      length: file.size,
      disposition: attachment(file.name),
    });
  }

  /** Yayındaki etkinliğin görselleri. İçerik hiç değişmediği için uzun süre önbellekte kalabilir. */
  @Get('public/files/:fileId')
  @Public()
  async downloadPublic(
    @Param('fileId', ParseUUIDPipe) fileId: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    const file = await this.files.openPublic(fileId);
    protect(response);
    response.setHeader('Cache-Control', 'public, max-age=86400, immutable');
    return new StreamableFile(file.stream, { type: file.mimeType, length: file.size });
  }

  @Get('events/:eventId/files/theme-image/:fileId')
  @EventAccess('organizer')
  @ApiParam({ name: 'eventId', format: 'uuid' })
  themeImageStatus(@CurrentEvent() event: EventContext, @Param('fileId', ParseUUIDPipe) fileId: string) {
    return this.files.eventImageStatus(event.id, fileId, 'theme_image');
  }

  /** Tema görseli (logo, kapak, arka plan). Tarama bitene kadar temada kullanılamaz. */
  @Post('events/:eventId/files/theme-image')
  @EventAccess('organizer')
  @ApiParam({ name: 'eventId', format: 'uuid' })
  @FileUpload('theme_image')
  uploadThemeImage(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @UploadedFile() upload: UploadedFileData | undefined,
  ) {
    return this.uploadEventImage(actor, event, upload, 'theme_image');
  }

  @Get('events/:eventId/files/sponsor-logo/:fileId')
  @EventAccess('organizer')
  @ApiParam({ name: 'eventId', format: 'uuid' })
  sponsorLogoStatus(@CurrentEvent() event: EventContext, @Param('fileId', ParseUUIDPipe) fileId: string) {
    return this.files.eventImageStatus(event.id, fileId, 'sponsor_logo');
  }

  @Post('events/:eventId/files/sponsor-logo')
  @EventAccess('organizer')
  @ApiParam({ name: 'eventId', format: 'uuid' })
  @FileUpload('sponsor_logo')
  uploadSponsorLogo(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @UploadedFile() upload: UploadedFileData | undefined,
  ) {
    return this.uploadEventImage(actor, event, upload, 'sponsor_logo');
  }

  private async uploadEventImage(
    actor: Actor,
    event: EventContext,
    upload: UploadedFileData | undefined,
    purpose: 'theme_image' | 'sponsor_logo',
  ) {
    const { file } = await this.files.store(actor, {
      eventId: event.id,
      purpose,
      upload,
      prepare: async (tx) => {
        await lockEventForWrite(tx, event.id);
      },
    });
    return file;
  }
}
