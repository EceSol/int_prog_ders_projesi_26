import {
  announceAwardsSchema,
  awardCategoryCreateSchema,
  awardCategoryUpdateSchema,
  determineAwardsSchema,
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
  Public,
} from '../../common/access/access.js';
import { notFound } from '../../common/errors/app-error.js';
import { AwardsService } from './awards.service.js';

class AwardCategoryCreateDto extends createZodDto(awardCategoryCreateSchema) {}
class AwardCategoryUpdateDto extends createZodDto(awardCategoryUpdateSchema) {}
class DetermineAwardsDto extends createZodDto(determineAwardsSchema) {}
class AnnounceAwardsDto extends createZodDto(announceAwardsSchema) {}

/** Ödül kategorileri, kazananları belirleme ve sonuçları açıklama: organizatör uçları. */
@ApiTags('Ödüller')
@ApiParam({ name: 'eventId', format: 'uuid' })
@Controller('events/:eventId')
export class AwardsController {
  constructor(private readonly awards: AwardsService) {}

  @Get('awards/overview')
  @EventAccess('organizer')
  overview(@CurrentEvent() event: EventContext) {
    return this.awards.overview(event);
  }

  @Post('award-categories')
  @EventAccess('organizer')
  createCategory(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Body() body: AwardCategoryCreateDto,
  ) {
    return this.awards.createCategory(actor, event, body);
  }

  @Patch('award-categories/:categoryId')
  @EventAccess('organizer')
  @HttpCode(204)
  updateCategory(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('categoryId', ParseUUIDPipe) categoryId: string,
    @Body() body: AwardCategoryUpdateDto,
  ) {
    return this.awards.updateCategory(actor, event, categoryId, body);
  }

  @Delete('award-categories/:categoryId')
  @EventAccess('organizer')
  @HttpCode(204)
  deleteCategory(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('categoryId', ParseUUIDPipe) categoryId: string,
  ) {
    return this.awards.deleteCategory(actor, event, categoryId);
  }

  /** Kategorinin kazananlarını (sırayla) yazar; boş liste temizler. */
  @Put('award-categories/:categoryId/awards')
  @EventAccess('organizer')
  @HttpCode(204)
  determine(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('categoryId', ParseUUIDPipe) categoryId: string,
    @Body() body: DetermineAwardsDto,
  ) {
    return this.awards.determine(actor, event, categoryId, body);
  }

  @Post('awards/announce')
  @EventAccess('organizer')
  @HttpCode(200)
  announce(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Body() body: AnnounceAwardsDto,
  ) {
    return this.awards.announce(actor, event, body);
  }
}

/** Herkese açık sonuçlar: açıklanma zamanı gelmeden kazanan dönmez. */
@ApiTags('Ödüller')
@Controller('public/events/:slug/awards')
export class AwardsPublicController {
  constructor(private readonly awards: AwardsService) {}

  @Get()
  @Public()
  getPublic(@Param('slug') slug: string) {
    // Biçimi bozuk bir kısa ad hiçbir etkinliğe ait olamaz; veritabanına sorulmadan "yok" denir.
    if (!slugSchema.safeParse(slug).success) throw notFound('Etkinlik');
    return this.awards.publicResults(slug);
  }
}
