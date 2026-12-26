import { Module } from '@nestjs/common';
import { AttendanceModule } from '../attendance/attendance.module.js';
import { AnnouncementsController, AnnouncementsPublicController } from './announcements.controller.js';
import { AnnouncementsService } from './announcements.service.js';
import { CertificatesController, PersonalCertificatesController } from './certificates.controller.js';
import { CertificatesService } from './certificates.service.js';
import { RemindersService } from './reminders.service.js';

@Module({
  controllers: [AnnouncementsController, AnnouncementsPublicController],
  providers: [AnnouncementsService, RemindersService],
})
export class AnnouncementsModule {}
@Module({
  imports: [AttendanceModule],
  controllers: [CertificatesController, PersonalCertificatesController],
  providers: [CertificatesService],
})
export class CertificatesModule {}
