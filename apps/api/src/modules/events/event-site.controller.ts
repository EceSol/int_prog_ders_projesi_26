import { slugSchema } from '@gamejam/shared';
import { Controller, Get, Param } from '@nestjs/common';
import { ApiParam, ApiTags } from '@nestjs/swagger';
import { CurrentEvent, EventAccess, type EventContext, Public } from '../../common/access/access.js';
import { notFound } from '../../common/errors/app-error.js';
import { EventSiteService } from './event-site.service.js';

@ApiTags('Etkinlik sayfası')
@Controller()
export class EventSiteController {
  constructor(private readonly site: EventSiteService) {}

  /** Herkese açık etkinlik sayfası. Yalnızca yayındaki ve arşivdeki etkinlik; taslak 404 verir. */
  @Get('public/events/:slug')
  @Public()
  getPublic(@Param('slug') slug: string) {
    // Biçimi bozuk bir kısa ad hiçbir etkinliğe ait olamaz; veritabanına sorulmadan "yok" denir.
    if (!slugSchema.safeParse(slug).success) throw notFound('Etkinlik');
    return this.site.getPublic(slug);
  }

  /** Yalnızca sayfanın teması: stil dosyası bunu ister, bütün sayfa yeniden kurulmaz. */
  @Get('public/events/:slug/theme')
  @Public()
  getPublicTheme(@Param('slug') slug: string) {
    if (!slugSchema.safeParse(slug).success) throw notFound('Etkinlik');
    return this.site.getPublicTheme(slug);
  }

  /** Aynı sayfa, taslak dahil: organizatör yayınlamadan önce nasıl göründüğüne bakar. */
  @Get('events/:eventId/preview')
  @EventAccess('organizer')
  @ApiParam({ name: 'eventId', format: 'uuid' })
  preview(@CurrentEvent() event: EventContext) {
    return this.site.getPreview(event.id);
  }
}
