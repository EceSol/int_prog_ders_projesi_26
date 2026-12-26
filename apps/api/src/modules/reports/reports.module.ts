import { Module } from '@nestjs/common';
import { AttendanceModule } from '../attendance/attendance.module.js';
import { AdminReportsController, EventReportsController } from './reports.controller.js';
import { ReportsService } from './reports.service.js';

@Module({
  imports: [AttendanceModule],
  controllers: [EventReportsController, AdminReportsController],
  providers: [ReportsService],
})
export class ReportsModule {}
