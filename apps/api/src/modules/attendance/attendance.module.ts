import { Module } from '@nestjs/common';
import { AttendanceController, ScanController } from './attendance.controller.js';
import { AttendanceService } from './attendance.service.js';
import { QrTokenService } from './qr-token.service.js';

/** Yoklama (yönerge §08). Eğitim yetki yardımcıları training-access.ts'ten gelir. */
@Module({
  controllers: [AttendanceController, ScanController],
  providers: [AttendanceService, QrTokenService],
  exports: [AttendanceService],
})
export class AttendanceModule {}
