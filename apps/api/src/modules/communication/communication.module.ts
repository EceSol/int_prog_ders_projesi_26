import { Module } from '@nestjs/common';
import { AttendanceModule } from '../attendance/attendance.module.js';
import { AnnouncementsController, AnnouncementsPublicController } from './announcements.controller.js';
import { AnnouncementsService } from './announcements.service.js';
import { CertificatesController, PersonalCertificatesController } from './certificates.controller.js';
import { CertificatesService } from './certificates.service.js';
import { EmailsController } from './emails.controller.js';
import { EmailsService } from './emails.service.js';
import { RemindersService } from './reminders.service.js';

@Module({
  imports: [AttendanceModule],
  controllers: [AnnouncementsController, AnnouncementsPublicController, EmailsController],
  providers: [AnnouncementsService, EmailsService, RemindersService],
})
export class AnnouncementsModule {}
@Module({
  imports: [AttendanceModule],
  controllers: [CertificatesController, PersonalCertificatesController],
  providers: [CertificatesService],
})
export class CertificatesModule {}
