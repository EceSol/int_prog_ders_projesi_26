import {
  attendanceSessionInputSchema,
  manualAttendanceSchema,
  openQrSchema,
  scanAttendanceSchema,
} from '@gamejam/shared';
import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiParam, ApiTags } from '@nestjs/swagger';
import { createZodDto } from 'nestjs-zod';
import {
  type Actor,
  CurrentActor,
  CurrentEvent,
  EventAccess,
  type EventContext,
  SignedIn,
} from '../../common/access/access.js';
import { AttendanceService } from './attendance.service.js';

class SessionDto extends createZodDto(attendanceSessionInputSchema) {}
class OpenQrDto extends createZodDto(openQrSchema) {}
class ScanDto extends createZodDto(scanAttendanceSchema) {}
class MarkDto extends createZodDto(manualAttendanceSchema) {}

/** Eğitmen ve organizatör tarafı: oturumlar, QR ve elle yoklama; devam oranı. */
@ApiTags('Yoklama')
@Controller('events/:eventId')
@ApiParam({ name: 'eventId', format: 'uuid' })
export class AttendanceController {
  constructor(private readonly attendance: AttendanceService) {}

  @Get('trainings/:trainingId/sessions')
  @EventAccess('organizer', 'instructor', 'assistant', 'participant')
  listSessions(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('trainingId', ParseUUIDPipe) trainingId: string,
  ) {
    return this.attendance.listSessions(actor, event, trainingId);
  }

  /** Organizatör ve bu eğitimin ekibi oturum ekler. */
  @Post('trainings/:trainingId/sessions')
  @EventAccess('organizer', 'instructor', 'assistant')
  createSession(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('trainingId', ParseUUIDPipe) trainingId: string,
    @Body() body: SessionDto,
  ) {
    return this.attendance.createSession(actor, event, trainingId, body);
  }

  @Get('attendance/sessions/:sessionId')
  @EventAccess('organizer', 'instructor', 'assistant')
  sessionDetail(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
  ) {
    return this.attendance.sessionDetail(actor, event, sessionId);
  }

  @Post('attendance/sessions/:sessionId/qr/open')
  @HttpCode(200)
  @EventAccess('organizer', 'instructor', 'assistant')
  openQr(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Body() body: OpenQrDto,
  ) {
    return this.attendance.openQr(actor, event, sessionId, body.minutes);
  }

  @Post('attendance/sessions/:sessionId/qr/close')
  @HttpCode(204)
  @EventAccess('organizer', 'instructor', 'assistant')
  closeQr(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
  ) {
    return this.attendance.closeQr(actor, event, sessionId);
  }

  @Get('attendance/sessions/:sessionId/qr')
  @EventAccess('organizer', 'instructor', 'assistant')
  currentQr(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
  ) {
    return this.attendance.currentQr(actor, event, sessionId);
  }

  @Post('attendance/sessions/:sessionId/records')
  @HttpCode(200)
  @EventAccess('organizer', 'instructor', 'assistant')
  mark(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Body() body: MarkDto,
  ) {
    return this.attendance.mark(actor, event, sessionId, body);
  }

  @Get('attendance/summary')
  @EventAccess('organizer')
  summary(@CurrentEvent() event: EventContext) {
    return this.attendance.summary(event);
  }

  @Get('attendance/me')
  @EventAccess('participant')
  mine(@CurrentActor() actor: Actor, @CurrentEvent() event: EventContext) {
    return this.attendance.mine(actor, event);
  }
}

/** Katılımcının okuttuğu QR. Etkinlik adreste değil jetonun içinde olduğu için kapı yalnızca oturumu denetler. */
@ApiTags('Yoklama')
@Controller('attendance')
export class ScanController {
  constructor(private readonly attendance: AttendanceService) {}

  @Post('scan')
  @SignedIn()
  scan(@CurrentActor() actor: Actor, @Body() body: ScanDto) {
    return this.attendance.scan(actor, body);
  }
}
