import { emailDeliveriesQuerySchema } from '@gamejam/shared';
import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiParam, ApiTags } from '@nestjs/swagger';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import {
  type Actor,
  CurrentActor,
  CurrentEvent,
  EventAccess,
  type EventContext,
} from '../../common/access/access.js';
import { EmailsService } from './emails.service.js';

class EmailDeliveriesQueryDto extends createZodDto(emailDeliveriesQuerySchema) {}
/** İçerik kuralları şablona göre değişir; ayrıntılı denetim serviste, o şablonun değişkenleriyle yapılır. */
class EmailTemplateDto extends createZodDto(z.strictObject({ subject: z.string(), body: z.string() })) {}

@ApiTags('E-postalar')
@ApiParam({ name: 'eventId', format: 'uuid' })
@Controller('events/:eventId/emails')
@EventAccess('organizer')
export class EmailsController {
  constructor(private readonly emails: EmailsService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  deliveries(@CurrentEvent() event: EventContext, @Query() query: EmailDeliveriesQueryDto) {
    return this.emails.deliveries(event.id, query);
  }

  @Get('templates')
  templates(@CurrentEvent() event: EventContext) {
    return this.emails.templates(event.id);
  }

  @Get('templates/:key')
  template(@CurrentEvent() event: EventContext, @Param('key') key: string) {
    return this.emails.template(event.id, key);
  }

  @Put('templates/:key')
  saveTemplate(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('key') key: string,
    @Body() body: EmailTemplateDto,
  ) {
    return this.emails.saveTemplate(actor, event, key, body);
  }

  @Delete('templates/:key')
  resetTemplate(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('key') key: string,
  ) {
    return this.emails.resetTemplate(actor, event, key);
  }

  @Post(':id/resend')
  @HttpCode(204)
  resend(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.emails.resend(actor, event, id);
  }
}
