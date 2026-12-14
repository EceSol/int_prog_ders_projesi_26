import { Module } from '@nestjs/common';
import { FileStorage, LocalFileStorage } from '../files/file-storage.js';
import { FeedbackService } from './feedback.service.js';
import { MaterialsService } from './materials.service.js';
import { QuestionsService } from './questions.service.js';
import { TrainingsController } from './trainings.controller.js';
import { TrainingsService } from './trainings.service.js';

/** Eğitim kampı (yönerge §06). Dosya modülünün FileStorage'ı dışarı açılmadığı için materyal indirmesi kendi örneğini kullanır. */
@Module({
  controllers: [TrainingsController],
  providers: [
    TrainingsService,
    MaterialsService,
    QuestionsService,
    FeedbackService,
    { provide: FileStorage, useClass: LocalFileStorage },
  ],
  exports: [TrainingsService],
})
export class TrainingModule {}
