import { Module } from '@nestjs/common';
import { AccountsModule } from '../accounts/accounts.module.js';
import { EventStaffService } from './event-staff.service.js';
import { EventsController } from './events.controller.js';
import { EventsService } from './events.service.js';

@Module({
  imports: [AccountsModule],
  controllers: [EventsController],
  providers: [EventsService, EventStaffService],
})
export class EventsModule {}
