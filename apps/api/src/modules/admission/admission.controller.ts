import {
  acceptInvitationSchema,
  cancelParticipantSchema,
  extendInvitationSchema,
  inviteNextSchema,
  leaveEventSchema,
} from '@gamejam/shared';
import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiParam, ApiTags } from '@nestjs/swagger';
import { createZodDto } from 'nestjs-zod';
import {
  type Actor,
  ApplicantAccess,
  CurrentActor,
  CurrentEvent,
  EventAccess,
  type EventContext,
  SignedIn,
} from '../../common/access/access.js';
import { AdmissionReadService } from './admission-read.service.js';
import { AdmissionService } from './admission.service.js';

class AcceptInvitationDto extends createZodDto(acceptInvitationSchema) {}
class InviteNextDto extends createZodDto(inviteNextSchema) {}
class ExtendInvitationDto extends createZodDto(extendInvitationSchema) {}
class CancelParticipantDto extends createZodDto(cancelParticipantSchema) {}
class LeaveEventDto extends createZodDto(leaveEventSchema) {}

/** Organizatörün kabul ve davet ekranı. */
@ApiTags('Kabul ve davet')
@Controller('events/:eventId')
@ApiParam({ name: 'eventId', format: 'uuid' })
export class AdmissionController {
  constructor(
    private readonly admission: AdmissionService,
    private readonly read: AdmissionReadService,
  ) {}

  @Get('admission')
  @EventAccess('organizer')
  overview(@CurrentEvent() event: EventContext) {
    return this.read.overview(event.id);
  }

  /** Sonuçları açıklanma zamanını beklemeden şimdi açıklar. */
  @Post('admission/publish')
  @HttpCode(200)
  @EventAccess('organizer')
  publish(@CurrentActor() actor: Actor, @CurrentEvent() event: EventContext) {
    return this.admission.publish(actor, event.id, true);
  }

  @Post('admission/invite-next')
  @EventAccess('organizer')
  inviteNext(@CurrentActor() actor: Actor, @CurrentEvent() event: EventContext, @Body() body: InviteNextDto) {
    return this.admission.inviteNext(actor, event.id, body.category);
  }

  @Post('admission/applications/:applicationId/invite')
  @EventAccess('organizer')
  invite(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('applicationId', ParseUUIDPipe) applicationId: string,
  ) {
    return this.admission.inviteApplication(actor, event.id, applicationId);
  }

  @Post('admission/invitations/:invitationId/resend')
  @HttpCode(200)
  @EventAccess('organizer')
  resend(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('invitationId', ParseUUIDPipe) invitationId: string,
  ) {
    return this.admission.resend(actor, event.id, invitationId);
  }

  @Post('admission/invitations/:invitationId/extend')
  @HttpCode(200)
  @EventAccess('organizer')
  extend(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('invitationId', ParseUUIDPipe) invitationId: string,
    @Body() body: ExtendInvitationDto,
  ) {
    return this.admission.extend(actor, event.id, invitationId, body);
  }

  @Post('admission/participants/:participantId/cancel')
  @HttpCode(200)
  @EventAccess('organizer')
  cancel(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('participantId', ParseUUIDPipe) participantId: string,
    @Body() body: CancelParticipantDto,
  ) {
    return this.admission.cancelParticipant(actor, event.id, participantId, body.reason);
  }

  /** Katılımcı etkinlikten kendisi ayrılır. */
  @Post('participation/leave')
  @HttpCode(200)
  @EventAccess('participant')
  leave(@CurrentActor() actor: Actor, @CurrentEvent() event: EventContext, @Body() body: LeaveEventDto) {
    return this.admission.leave(actor, event.id, body.reason);
  }
}

/** Davet edilen kişinin uçları. Davet yalnızca sahibine görünür; başkasınınki "bulunamadı" döner. */
@ApiTags('Kabul ve davet')
@Controller('invitations')
export class InvitationsController {
  constructor(
    private readonly admission: AdmissionService,
    private readonly read: AdmissionReadService,
  ) {}

  @Get()
  @ApplicantAccess()
  mine(@CurrentActor() actor: Actor) {
    return this.read.mine(actor);
  }

  @Get(':invitationId')
  @ApplicantAccess()
  detail(@CurrentActor() actor: Actor, @Param('invitationId', ParseUUIDPipe) invitationId: string) {
    return this.read.detail(actor, invitationId);
  }

  /** Kabul tam hesap ister: katılımcı paneli parolayla açılan oturumla kullanılır. */
  @Post(':invitationId/accept')
  @HttpCode(200)
  @SignedIn()
  accept(
    @CurrentActor() actor: Actor,
    @Param('invitationId', ParseUUIDPipe) invitationId: string,
    @Body() body: AcceptInvitationDto,
  ) {
    return this.admission.accept(actor, invitationId, body);
  }

  /** Katılmayacağını bildirmek için hesap açmak gerekmez. */
  @Post(':invitationId/decline')
  @HttpCode(200)
  @ApplicantAccess()
  decline(@CurrentActor() actor: Actor, @Param('invitationId', ParseUUIDPipe) invitationId: string) {
    return this.admission.decline(actor, invitationId);
  }
}
