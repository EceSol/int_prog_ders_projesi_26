import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { Logger } from 'nestjs-pino';
import { WorkerModule } from './app.module.js';
import { QueueService } from './common/queue/queue.service.js';
import { loadEnv } from './config/env.js';
import { MailProcessor } from './modules/mail/mail.processor.js';

/** API ile aynı kod, ayrı süreç: HTTP dinlemez, yalnızca kuyruktaki işleri yürütür. */
const app = await NestFactory.createApplicationContext(WorkerModule.forRoot(loadEnv()), { bufferLogs: true });
const logger = app.get(Logger);
app.useLogger(logger);
app.enableShutdownHooks();

const queue = app.get(QueueService);
const mail = app.get(MailProcessor);
await queue.work('email.send', (data, attempt) => mail.process(data, attempt));
await queue.schedule('email.close-abandoned', '*/10 * * * *', () => mail.closeAbandoned());
logger.log('Worker hazır', 'Worker');
