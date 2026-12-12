import {
  faqSchema,
  reorderSchema,
  sponsorSchema,
  updateFaqSchema,
  updateSponsorSchema,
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
import { EventContentService } from './event-content.service.js';

class FaqDto extends createZodDto(faqSchema) {}
class UpdateFaqDto extends createZodDto(updateFaqSchema) {}
class SponsorDto extends createZodDto(sponsorSchema) {}
class UpdateSponsorDto extends createZodDto(updateSponsorSchema) {}
class ReorderDto extends createZodDto(reorderSchema) {}

/** Etkinlik sayfasının içeriği: sık sorulan sorular ve sponsorlar. Yalnızca organizatör yönetir. */
@ApiTags('Etkinlik içeriği')
@Controller('events/:eventId')
@ApiParam({ name: 'eventId', format: 'uuid' })
export class EventContentController {
  constructor(private readonly content: EventContentService) {}

  @Get('faqs')
  @EventAccess('organizer')
  listFaqs(@CurrentEvent() event: EventContext) {
    return this.content.listFaqs(event);
  }

  @Post('faqs')
  @EventAccess('organizer')
  createFaq(@CurrentEvent() event: EventContext, @Body() body: FaqDto) {
    return this.content.createFaq(event, body);
  }

  /** "order" bir kayıt kimliği değildir; kimlik alan yollardan önce tanımlanır. */
  @Put('faqs/order')
  @EventAccess('organizer')
  @HttpCode(204)
  reorderFaqs(@CurrentEvent() event: EventContext, @Body() body: ReorderDto) {
    return this.content.reorderFaqs(event, body.ids);
  }

  @Patch('faqs/:faqId')
  @EventAccess('organizer')
  @HttpCode(204)
  updateFaq(
    @CurrentEvent() event: EventContext,
    @Param('faqId', ParseUUIDPipe) faqId: string,
    @Body() body: UpdateFaqDto,
  ) {
    return this.content.updateFaq(event, faqId, body);
  }

  @Delete('faqs/:faqId')
  @EventAccess('organizer')
  @HttpCode(204)
  deleteFaq(@CurrentEvent() event: EventContext, @Param('faqId', ParseUUIDPipe) faqId: string) {
    return this.content.deleteFaq(event, faqId);
  }

  @Get('sponsors')
  @EventAccess('organizer')
  listSponsors(@CurrentEvent() event: EventContext) {
    return this.content.listSponsors(event);
  }

  @Post('sponsors')
  @EventAccess('organizer')
  createSponsor(@CurrentActor() actor: Actor, @CurrentEvent() event: EventContext, @Body() body: SponsorDto) {
    return this.content.createSponsor(actor, event, body);
  }

  @Put('sponsors/order')
  @EventAccess('organizer')
  @HttpCode(204)
  reorderSponsors(@CurrentEvent() event: EventContext, @Body() body: ReorderDto) {
    return this.content.reorderSponsors(event, body.ids);
  }

  @Patch('sponsors/:sponsorId')
  @EventAccess('organizer')
  @HttpCode(204)
  updateSponsor(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('sponsorId', ParseUUIDPipe) sponsorId: string,
    @Body() body: UpdateSponsorDto,
  ) {
    return this.content.updateSponsor(actor, event, sponsorId, body);
  }

  @Delete('sponsors/:sponsorId')
  @EventAccess('organizer')
  @HttpCode(204)
  deleteSponsor(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('sponsorId', ParseUUIDPipe) sponsorId: string,
  ) {
    return this.content.deleteSponsor(actor, event, sponsorId);
  }
}
