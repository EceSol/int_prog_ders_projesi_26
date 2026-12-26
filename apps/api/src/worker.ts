import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { Logger } from 'nestjs-pino';
import { WorkerModule } from './app.module.js';
import { QueueService } from './common/queue/queue.service.js';
import { loadEnv } from './config/env.js';
import { AdmissionService } from './modules/admission/admission.service.js';
import { AnnouncementsService } from './modules/communication/announcements.service.js';
import { RemindersService } from './modules/communication/reminders.service.js';
import { FilesProcessor } from './modules/files/files.processor.js';
import { GameBuildService } from './modules/jam/game-build.service.js';
import { MailProcessor } from './modules/mail/mail.processor.js';
import { RetentionService } from './modules/retention/retention.service.js';

/** API ile aynı kod, ayrı süreç: HTTP dinlemez, yalnızca kuyruktaki işleri yürütür. */
const app = await NestFactory.createApplicationContext(WorkerModule.forRoot(loadEnv()), { bufferLogs: true });
const logger = app.get(Logger);
app.useLogger(logger);
app.enableShutdownHooks();

const queue = app.get(QueueService);
const announcements = app.get(AnnouncementsService);
await queue.schedule('announcements.tick', '* * * * *', () => announcements.tick());
const reminders = app.get(RemindersService);
await queue.schedule('reminders.tick', '*/10 * * * *', () => reminders.tick());
const retention = app.get(RetentionService);
await queue.schedule('retention.tick', '30 4 * * *', () => retention.tick());
const mail = app.get(MailProcessor);
await queue.work('email.send', (data, attempt) => mail.process(data, attempt));
await queue.schedule('email.close-abandoned', '*/10 * * * *', () => mail.closeAbandoned());
const scanner = app.get(FilesProcessor);
await queue.work('file.scan', (data, attempt) => scanner.process(data, attempt));
await queue.schedule('file.retry-failed', '17 * * * *', () => scanner.retryFailed());
const admission = app.get(AdmissionService);
await queue.schedule('admission.tick', '* * * * *', () => admission.tick());
await queue.work('invitation.remind', (data) => admission.remind(data));
const gameBuilds = app.get(GameBuildService);
await queue.work('game.unpack', (data, attempt) => gameBuilds.unpack(data, attempt));
logger.log('Worker hazır', 'Worker');
