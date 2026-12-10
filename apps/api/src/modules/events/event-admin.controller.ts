import { adminEventsQuerySchema } from '@gamejam/shared';
import { Controller, Get, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { createZodDto } from 'nestjs-zod';
import { AdminOnly } from '../../common/access/access.js';
import { EventsService } from './events.service.js';

class AdminEventsQueryDto extends createZodDto(adminEventsQuerySchema) {}

@ApiTags('Etkinlik')
@Controller('admin/events')
export class EventAdminController {
  constructor(private readonly events: EventsService) {}

  /** Yönetim sayfasının listesi: taslak, yayın ve arşiv hepsi görünür. */
  @Get()
  @AdminOnly()
  list(@Query() query: AdminEventsQueryDto) {
    return this.events.listForAdmin(query);
  }
}
