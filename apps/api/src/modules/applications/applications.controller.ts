import {
  applicationDraftSchema,
  applicationsQuerySchema,
  createFormVersionSchema,
  documentRequestSchema,
  markIneligibleSchema,
  signInLinkSchema,
  submitApplicationSchema,
  verifyApplicationSchema,
  withdrawApplicationSchema,
} from '@gamejam/shared';
import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UploadedFile,
} from '@nestjs/common';
import { ApiParam, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { createZodDto } from 'nestjs-zod';
import {
  type Actor,
  ApplicantAccess,
  CurrentActor,
  CurrentEvent,
  EventAccess,
  type EventContext,
  Public,
} from '../../common/access/access.js';
import type { UploadedFileData } from '../files/files.service.js';
import { FileUpload } from '../files/upload.js';
import { ApplicantAccessService } from './applicant-access.service.js';
import { ApplicationFormService } from './application-form.service.js';
import { ApplicationReviewService } from './application-review.service.js';
import { ApplicationsService } from './applications.service.js';

class SignInLinkDto extends createZodDto(signInLinkSchema) {}
class ApplicationDraftDto extends createZodDto(applicationDraftSchema) {}
class SubmitDto extends createZodDto(submitApplicationSchema) {}
class WithdrawDto extends createZodDto(withdrawApplicationSchema) {}
class ApplicationsQueryDto extends createZodDto(applicationsQuerySchema) {}
class VerifyDto extends createZodDto(verifyApplicationSchema) {}
class MarkIneligibleDto extends createZodDto(markIneligibleSchema) {}
class DocumentRequestDto extends createZodDto(documentRequestSchema) {}
class CreateFormVersionDto extends createZodDto(createFormVersionSchema) {}

/** Başvuru girişi: parolasız, e-postadaki bağlantıyla. Herkese açık olduğu için hız sınırı sıkıdır. */
@ApiTags('Başvuru girişi')
@Controller('applicant')
export class ApplicantAccessController {
  constructor(private readonly access: ApplicantAccessService) {}

  /** Cevap hesap var olsa da olmasa da aynıdır (202, gövdesiz). */
  @Post('sign-in-link')
  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @HttpCode(202)
  requestLink(@Body() body: SignInLinkDto) {
    return this.access.requestLink(body);
  }

  /** Başvuru formundaki etkinlik seçimi: başvurusu açık ya da yeni kapanmış etkinlikler. */
  @Get('open-events')
  @Public()
  openEvents() {
    return this.access.openEvents();
  }
}

/** Adayın kendi başvurusu. Başkasının başvurusuna adresle ulaşılamaz: kişi her zaman oturumundan bulunur. */
@ApiTags('Başvuru')
@Controller()
export class ApplicantApplicationsController {
  constructor(private readonly applications: ApplicationsService) {}

  @Get('applicant/overview')
  @ApplicantAccess()
  overview(@CurrentActor() actor: Actor) {
    return this.applications.overview(actor);
  }

  /** Fakülte ve bölüm listesi (salt okunur). */
  @Get('faculties')
  @ApplicantAccess()
  faculties() {
    return this.applications.faculties();
  }

  @Get('applicant/events/:eventId/application')
  @ApplicantAccess()
  @ApiParam({ name: 'eventId', format: 'uuid' })
  get(@CurrentActor() actor: Actor, @Param('eventId', ParseUUIDPipe) eventId: string) {
    return this.applications.get(actor, eventId);
  }

  @Patch('applicant/events/:eventId/application')
  @ApplicantAccess()
  @ApiParam({ name: 'eventId', format: 'uuid' })
  saveDraft(
    @CurrentActor() actor: Actor,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Body() body: ApplicationDraftDto,
  ) {
    return this.applications.saveDraft(actor, eventId, body);
  }

  @Post('applicant/events/:eventId/application/transcript')
  @ApplicantAccess()
  @ApiParam({ name: 'eventId', format: 'uuid' })
  @FileUpload('transcript')
  uploadTranscript(
    @CurrentActor() actor: Actor,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @UploadedFile() upload: UploadedFileData | undefined,
  ) {
    return this.applications.uploadTranscript(actor, eventId, upload);
  }

  @Post('applicant/events/:eventId/application/submit')
  @ApplicantAccess()
  @ApiParam({ name: 'eventId', format: 'uuid' })
  @HttpCode(200)
  submit(
    @CurrentActor() actor: Actor,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Body() body: SubmitDto,
  ) {
    return this.applications.submit(actor, eventId, body);
  }

  @Post('applicant/events/:eventId/application/withdraw')
  @ApplicantAccess()
  @ApiParam({ name: 'eventId', format: 'uuid' })
  @HttpCode(200)
  withdraw(
    @CurrentActor() actor: Actor,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Body() body: WithdrawDto,
  ) {
    return this.applications.withdraw(actor, eventId, body);
  }
}

/** Organizatörün başvuru ekranı: liste, detay, doğrulama, uygun değil, belge talebi ve form oluşturucu. */
@ApiTags('Başvuru yönetimi')
@Controller('events/:eventId')
@ApiParam({ name: 'eventId', format: 'uuid' })
export class ApplicationReviewController {
  constructor(
    private readonly review: ApplicationReviewService,
    private readonly forms: ApplicationFormService,
  ) {}

  @Get('applications')
  @EventAccess('organizer')
  list(@CurrentEvent() event: EventContext, @Query() query: ApplicationsQueryDto) {
    return this.review.list(event.id, query);
  }

  @Get('applications/:applicationId')
  @EventAccess('organizer')
  detail(@CurrentEvent() event: EventContext, @Param('applicationId', ParseUUIDPipe) applicationId: string) {
    return this.review.detail(event.id, applicationId);
  }

  @Post('applications/:applicationId/verify')
  @EventAccess('organizer')
  @HttpCode(204)
  verify(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('applicationId', ParseUUIDPipe) applicationId: string,
    @Body() body: VerifyDto,
  ) {
    return this.review.verify(actor, event, applicationId, body);
  }

  @Post('applications/:applicationId/ineligible')
  @EventAccess('organizer')
  @HttpCode(204)
  markIneligible(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('applicationId', ParseUUIDPipe) applicationId: string,
    @Body() body: MarkIneligibleDto,
  ) {
    return this.review.markIneligible(actor, event, applicationId, body);
  }

  @Post('applications/:applicationId/document-request')
  @EventAccess('organizer')
  requestDocument(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('applicationId', ParseUUIDPipe) applicationId: string,
    @Body() body: DocumentRequestDto,
  ) {
    return this.review.requestDocument(actor, event, applicationId, body);
  }

  @Get('application-form')
  @EventAccess('organizer')
  listForms(@CurrentEvent() event: EventContext) {
    return this.forms.list(event.id);
  }

  @Post('application-form')
  @EventAccess('organizer')
  createForm(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Body() body: CreateFormVersionDto,
  ) {
    return this.forms.create(actor, event, body);
  }

  @Post('application-form/:versionId/activate')
  @EventAccess('organizer')
  @HttpCode(204)
  activateForm(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('versionId', ParseUUIDPipe) versionId: string,
  ) {
    return this.forms.activate(actor, event, versionId);
  }
}
