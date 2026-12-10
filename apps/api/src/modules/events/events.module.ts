import { Module } from '@nestjs/common';
import { AccountsModule } from '../accounts/accounts.module.js';
import { EventAdminController } from './event-admin.controller.js';
import { EventContentController } from './event-content.controller.js';
import { EventContentService } from './event-content.service.js';
import { EventLifecycleService } from './event-lifecycle.service.js';
import { EventScheduleService } from './event-schedule.service.js';
import { EventSettingsController } from './event-settings.controller.js';
import { EventSiteController } from './event-site.controller.js';
import { EventSiteService } from './event-site.service.js';
import { EventStaffService } from './event-staff.service.js';
import { EventThemeController } from './event-theme.controller.js';
import { EventThemeService } from './event-theme.service.js';
import { EventsController } from './events.controller.js';
import { EventsService } from './events.service.js';

@Module({
  imports: [AccountsModule],
  controllers: [
    EventsController,
    EventAdminController,
    EventSettingsController,
    EventThemeController,
    EventContentController,
    EventSiteController,
  ],
  providers: [
    EventsService,
    EventLifecycleService,
    EventScheduleService,
    EventThemeService,
    EventContentService,
    EventSiteService,
    EventStaffService,
  ],
})
export class EventsModule {}
