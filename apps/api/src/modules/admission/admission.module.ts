import { Module } from '@nestjs/common';
import { AdmissionReadService } from './admission-read.service.js';
import { AdmissionController, InvitationsController } from './admission.controller.js';
import { AdmissionService } from './admission.service.js';

/** Kabul, davet ve yedek. Worker'da da yüklenir: zamanlı iş ve e-posta kancası buradan çalışır. */
@Module({
  controllers: [AdmissionController, InvitationsController],
  providers: [AdmissionService, AdmissionReadService],
  exports: [AdmissionService],
})
export class AdmissionModule {}
