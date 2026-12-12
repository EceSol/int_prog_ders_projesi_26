import {
  answerInputSchema,
  assignStaffSchema,
  cancelTrainingSchema,
  feedbackInputSchema,
  materialInputSchema,
  materialUploadQuerySchema,
  questionInputSchema,
  trainingInputSchema,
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
  UploadedFile,
} from '@nestjs/common';
import { ApiParam, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { createZodDto } from 'nestjs-zod';
import {
  type Actor,
  CurrentActor,
  CurrentEvent,
  EventAccess,
  type EventContext,
} from '../../common/access/access.js';
import type { UploadedFileData } from '../files/files.service.js';
import { FileUpload } from '../files/upload.js';
import { attachment, protectDownload } from './download.js';
import { FeedbackService } from './feedback.service.js';
import { MaterialsService } from './materials.service.js';
import { QuestionsService } from './questions.service.js';
import { TrainingsService } from './trainings.service.js';

class TrainingDto extends createZodDto(trainingInputSchema) {}
class CancelTrainingDto extends createZodDto(cancelTrainingSchema) {}
class AssignStaffDto extends createZodDto(assignStaffSchema) {}
class MaterialDto extends createZodDto(materialInputSchema) {}
class MaterialUploadQueryDto extends createZodDto(materialUploadQuerySchema) {}
class QuestionDto extends createZodDto(questionInputSchema) {}
class AnswerDto extends createZodDto(answerInputSchema) {}
class FeedbackDto extends createZodDto(feedbackInputSchema) {}

/** Eğitim kampı: takvim, ekip, materyal, soru–cevap ve değerlendirme. Etkinlik üyeleri okur; yazmayı rol belirler. */
@ApiTags('Eğitim')
@Controller('events/:eventId/trainings')
@ApiParam({ name: 'eventId', format: 'uuid' })
export class TrainingsController {
  constructor(
    private readonly trainings: TrainingsService,
    private readonly materials: MaterialsService,
    private readonly questions: QuestionsService,
    private readonly feedback: FeedbackService,
  ) {}

  @Get()
  @EventAccess('organizer', 'instructor', 'assistant', 'participant')
  list(@CurrentActor() actor: Actor, @CurrentEvent() event: EventContext) {
    return this.trainings.list(actor, event);
  }

  @Post()
  @EventAccess('organizer')
  create(@CurrentActor() actor: Actor, @CurrentEvent() event: EventContext, @Body() body: TrainingDto) {
    return this.trainings.create(actor, event, body);
  }

  @Get(':trainingId')
  @EventAccess('organizer', 'instructor', 'assistant', 'participant')
  get(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('trainingId', ParseUUIDPipe) trainingId: string,
  ) {
    return this.trainings.get(actor, event, trainingId);
  }

  @Patch(':trainingId')
  @EventAccess('organizer')
  update(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('trainingId', ParseUUIDPipe) trainingId: string,
    @Body() body: TrainingDto,
  ) {
    return this.trainings.update(actor, event, trainingId, body);
  }

  @Post(':trainingId/cancel')
  @HttpCode(200)
  @EventAccess('organizer')
  cancel(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('trainingId', ParseUUIDPipe) trainingId: string,
    @Body() body: CancelTrainingDto,
  ) {
    return this.trainings.cancel(actor, event, trainingId, body.reason);
  }

  @Post(':trainingId/complete')
  @HttpCode(200)
  @EventAccess('organizer')
  complete(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('trainingId', ParseUUIDPipe) trainingId: string,
  ) {
    return this.trainings.complete(actor, event, trainingId);
  }

  // ---------------------------------------------------------------- ekip

  @Post(':trainingId/staff')
  @EventAccess('organizer')
  assignStaff(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('trainingId', ParseUUIDPipe) trainingId: string,
    @Body() body: AssignStaffDto,
  ) {
    return this.trainings.assignStaff(actor, event, trainingId, body);
  }

  @Delete(':trainingId/staff/:staffId')
  @HttpCode(204)
  @EventAccess('organizer')
  removeStaff(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('trainingId', ParseUUIDPipe) trainingId: string,
    @Param('staffId', ParseUUIDPipe) staffId: string,
  ) {
    return this.trainings.removeStaff(actor, event, trainingId, staffId);
  }

  // ---------------------------------------------------------------- materyal

  @Get(':trainingId/materials')
  @EventAccess('organizer', 'instructor', 'assistant', 'participant')
  listMaterials(@CurrentEvent() event: EventContext, @Param('trainingId', ParseUUIDPipe) trainingId: string) {
    return this.materials.list(event, trainingId);
  }

  /** Metin ya da bağlantı. Yetki: organizatör ve bu eğitimin ekibi. */
  @Post(':trainingId/materials')
  @EventAccess('organizer', 'instructor', 'assistant')
  addMaterial(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('trainingId', ParseUUIDPipe) trainingId: string,
    @Body() body: MaterialDto,
  ) {
    return this.materials.add(actor, event, trainingId, body);
  }

  /** Dosya (PDF ya da görsel). Başlık ve tür adresin sorgusunda gelir: yükleme gövdesinde yalnızca dosya olur. */
  @Post(':trainingId/materials/upload')
  @EventAccess('organizer', 'instructor', 'assistant')
  @FileUpload('training_material')
  uploadMaterial(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('trainingId', ParseUUIDPipe) trainingId: string,
    @Query() query: MaterialUploadQueryDto,
    @UploadedFile() upload: UploadedFileData | undefined,
  ) {
    return this.materials.upload(actor, event, trainingId, query, upload);
  }

  @Get(':trainingId/materials/:materialId/file')
  @EventAccess('organizer', 'instructor', 'assistant', 'participant')
  async downloadMaterial(
    @CurrentEvent() event: EventContext,
    @Param('trainingId', ParseUUIDPipe) trainingId: string,
    @Param('materialId', ParseUUIDPipe) materialId: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    const file = await this.materials.openFile(event, trainingId, materialId);
    protectDownload(response);
    return new StreamableFile(file.stream, {
      type: file.mimeType,
      length: file.size,
      disposition: attachment(file.name),
    });
  }

  // ---------------------------------------------------------------- soru–cevap

  @Get(':trainingId/questions')
  @EventAccess('organizer', 'instructor', 'assistant', 'participant')
  listQuestions(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('trainingId', ParseUUIDPipe) trainingId: string,
  ) {
    return this.questions.list(actor, event, trainingId);
  }

  @Post(':trainingId/questions')
  @EventAccess('participant')
  ask(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('trainingId', ParseUUIDPipe) trainingId: string,
    @Body() body: QuestionDto,
  ) {
    return this.questions.ask(actor, event, trainingId, body);
  }

  @Post(':trainingId/questions/:questionId/answer')
  @HttpCode(200)
  @EventAccess('organizer', 'instructor', 'assistant')
  answer(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('trainingId', ParseUUIDPipe) trainingId: string,
    @Param('questionId', ParseUUIDPipe) questionId: string,
    @Body() body: AnswerDto,
  ) {
    return this.questions.answer(actor, event, trainingId, questionId, body);
  }

  // ---------------------------------------------------------------- değerlendirme

  @Get(':trainingId/feedback')
  @EventAccess('organizer', 'instructor', 'assistant', 'participant')
  getFeedback(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('trainingId', ParseUUIDPipe) trainingId: string,
  ) {
    return this.feedback.get(actor, event, trainingId);
  }

  @Post(':trainingId/feedback')
  @EventAccess('participant')
  submitFeedback(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('trainingId', ParseUUIDPipe) trainingId: string,
    @Body() body: FeedbackDto,
  ) {
    return this.feedback.submit(actor, event, trainingId, body);
  }
}
