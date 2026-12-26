import { adminReportsQuerySchema, eventReportQuerySchema } from '@gamejam/shared';
import { Controller, Get, Header, Query, StreamableFile } from '@nestjs/common';
import { ApiParam, ApiTags } from '@nestjs/swagger';
import { createZodDto } from 'nestjs-zod';
import {
  type Actor,
  AdminOnly,
  CurrentActor,
  CurrentEvent,
  EventAccess,
  type EventContext,
} from '../../common/access/access.js';
import { ReportsService } from './reports.service.js';

class EventReportQueryDto extends createZodDto(eventReportQuerySchema) {}
class AdminReportsQueryDto extends createZodDto(adminReportsQuerySchema) {}

@ApiTags('Raporlar')
@Controller('events/:eventId')
@ApiParam({ name: 'eventId', format: 'uuid' })
@EventAccess('organizer')
export class EventReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get('reports')
  @Header('Cache-Control', 'private, no-store')
  report(@CurrentEvent() event: EventContext, @Query() query: EventReportQueryDto) {
    return this.reports.eventReport(event, query);
  }

  @Get('reports.csv')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  async csv(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Query() query: EventReportQueryDto,
  ) {
    return new StreamableFile(await this.reports.export(actor, event, query, 'csv'), {
      type: 'text/csv; charset=utf-8',
      disposition: 'attachment; filename="etkinlik-raporu.csv"',
    });
  }

  @Get('reports.pdf')
  @Header('Cache-Control', 'private, no-store')
  async pdf(
    @CurrentActor() actor: Actor,
    @CurrentEvent() event: EventContext,
    @Query() query: EventReportQueryDto,
  ) {
    return new StreamableFile(await this.reports.export(actor, event, query, 'pdf'), {
      type: 'application/pdf',
      disposition: 'attachment; filename="etkinlik-raporu.pdf"',
    });
  }
}

@ApiTags('Raporlar')
@Controller('admin/reports')
export class AdminReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get()
  @AdminOnly()
  @Header('Cache-Control', 'private, no-store')
  report(@Query() query: AdminReportsQueryDto) {
    return this.reports.comparison(query);
  }
}
