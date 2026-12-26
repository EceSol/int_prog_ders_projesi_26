import { certificateTemplateSchema, revokeCertificateSchema } from '@gamejam/shared';
import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  StreamableFile,
} from '@nestjs/common';
import { createZodDto } from 'nestjs-zod';
import {
  type Actor,
  CurrentActor,
  CurrentEvent,
  EventAccess,
  type EventContext,
  Public,
  SignedIn,
} from '../../common/access/access.js';
import { CertificatesService } from './certificates.service.js';

class TemplateDto extends createZodDto(certificateTemplateSchema) {}
class RevokeDto extends createZodDto(revokeCertificateSchema) {}
@Controller('events/:eventId/certificates')
export class CertificatesController {
  constructor(private readonly service: CertificatesService) {}
  @Get()
  @EventAccess('organizer')
  overview(@CurrentEvent() event: EventContext) {
    return this.service.overview(event);
  }
  @Post('templates')
  @EventAccess('organizer')
  template(@CurrentActor() actor: Actor, @CurrentEvent() event: EventContext, @Body() input: TemplateDto) {
    return this.service.template(actor, event, input);
  }
  @Post('templates/:id/issue')
  @EventAccess('organizer')
  @HttpCode(200)
  issue(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.service.issue(actor, event, id);
  }
  @Post(':id/revoke')
  @EventAccess('organizer')
  @HttpCode(204)
  revoke(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: RevokeDto,
  ) {
    return this.service.revoke(actor, event, id, input.reason);
  }
}
@Controller('certificates')
export class PersonalCertificatesController {
  constructor(private readonly service: CertificatesService) {}
  @Get('mine')
  @SignedIn()
  mine(@CurrentActor() actor: Actor) {
    return this.service.mine(actor);
  }
  @Get(':id/pdf')
  @SignedIn()
  @Header('Cache-Control', 'private, no-store')
  async pdf(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string) {
    const stream = await this.service.pdf(actor, id);
    return new StreamableFile(stream, {
      type: 'application/pdf',
      disposition: `attachment; filename="belge-${id}.pdf"`,
    });
  }
  @Get('verify/:serial')
  @Public()
  @Header('Cache-Control', 'no-store')
  verify(@Param('serial') serial: string) {
    return this.service.verify(serial);
  }
}
