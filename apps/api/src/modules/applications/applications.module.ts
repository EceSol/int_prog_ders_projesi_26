import { Module } from '@nestjs/common';
import { ApplicantAccessService } from './applicant-access.service.js';
import { ApplicationFormService } from './application-form.service.js';
import { ApplicationReviewService } from './application-review.service.js';
import {
  ApplicantAccessController,
  ApplicantApplicationsController,
  ApplicationReviewController,
} from './applications.controller.js';
import { ApplicationsService } from './applications.service.js';

/** Başvuru girişi, adayın başvurusu, organizatörün inceleme ekranı ve etkinliğe özel form. Yalnızca API sürecinde yüklenir. */
@Module({
  controllers: [ApplicantAccessController, ApplicantApplicationsController, ApplicationReviewController],
  providers: [ApplicantAccessService, ApplicationsService, ApplicationReviewService, ApplicationFormService],
})
export class ApplicationsModule {}
