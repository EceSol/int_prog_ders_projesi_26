import { type DynamicModule, Global, Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_PIPE } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { LoggerModule } from 'nestjs-pino';
import { ZodValidationPipe } from 'nestjs-zod';
import { randomUUID } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { AccessGuard } from './common/access/access.guard.js';
import { OriginGuard } from './common/access/origin.guard.js';
import { CommonModule } from './common/common.module.js';
import { describeError } from './common/errors/describe-error.js';
import { ErrorFilter } from './common/errors/error.filter.js';
import { ENV, type Env } from './config/env.js';
import { DatabaseModule } from './db/database.module.js';
import { AccountsModule } from './modules/accounts/accounts.module.js';
import { AdmissionModule } from './modules/admission/admission.module.js';
import { AttendanceModule } from './modules/attendance/attendance.module.js';
import { ApplicationsModule } from './modules/applications/applications.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { EarningsModule } from './modules/earnings/earnings.module.js';
import { EventsModule } from './modules/events/events.module.js';
import { FilesModule } from './modules/files/files.module.js';
import { HealthController } from './modules/health/health.controller.js';
import { JamModule } from './modules/jam/jam.module.js';
import { JuryModule } from './modules/jury/jury.module.js';
import { AnnouncementsModule, CertificatesModule } from './modules/communication/communication.module.js';
import { MediaModule } from './modules/media/media.module.js';
import { MailModule } from './modules/mail/mail.module.js';
import { ReportsModule } from './modules/reports/reports.module.js';
import { ResourcesModule } from './modules/resources/resources.module.js';
import { TrainingModule } from './modules/training/training.module.js';
import { RetentionModule } from './modules/retention/retention.module.js';
import { SelectionModule } from './modules/selection/selection.module.js';
import { TeamsModule } from './modules/teams/teams.module.js';

@Global()
@Module({})
class ConfigModule {
  static forRoot(env: Env): DynamicModule {
    return { module: ConfigModule, providers: [{ provide: ENV, useValue: env }], exports: [ENV] };
  }
}

const logger = (env: Env) =>
  LoggerModule.forRoot({
    pinoHttp: {
      level: env.LOG_LEVEL,
      genReqId: () => randomUUID(),
      // Loga çerez, gövde, sorgu metni ve IP yazılmaz: yalnızca yöntem, yol ve iz kimliği.
      serializers: {
        req: (request: IncomingMessage & { id: string }) => ({
          id: request.id,
          method: request.method,
          path: request.url?.split('?')[0],
        }),
        res: (response: { statusCode: number }) => ({ status: response.statusCode }),
        err: ({ raw }: { raw: unknown }) => describeError(raw),
      },
      ...(env.NODE_ENV === 'development'
        ? { transport: { target: 'pino-pretty', options: { singleLine: true } } }
        : {}),
    },
  });

/** API ve worker'ın ortak parçaları: ayar, veritabanı, kuyruk, kimlik, e-posta. */
const core = (env: Env) => [
  ConfigModule.forRoot(env),
  logger(env),
  DatabaseModule,
  CommonModule,
  AuthModule,
  MailModule,
  FilesModule,
  AdmissionModule,
  AnnouncementsModule,
  JamModule,
  RetentionModule,
];

@Module({})
export class AppModule {
  static forRoot(env: Env): DynamicModule {
    return {
      module: AppModule,
      imports: [
        ...core(env),
        ThrottlerModule.forRoot([{ ttl: 60_000, limit: 300 }]),
        AccountsModule,
        ApplicationsModule,
        EventsModule,
        SelectionModule,
        JuryModule,
        CertificatesModule,
        TrainingModule,
        AttendanceModule,
        EarningsModule,
        ReportsModule,
        ResourcesModule,
        MediaModule,
        TeamsModule,
      ],
      controllers: [HealthController],
      providers: [
        { provide: APP_FILTER, useClass: ErrorFilter },
        { provide: APP_PIPE, useClass: ZodValidationPipe },
        // Sıra önemli: önce hız sınırı, sonra Origin, en son oturum ve yetki (veritabanına giden tek adım).
        { provide: APP_GUARD, useClass: ThrottlerGuard },
        { provide: APP_GUARD, useClass: OriginGuard },
        { provide: APP_GUARD, useClass: AccessGuard },
      ],
    };
  }
}

@Module({})
export class WorkerModule {
  static forRoot(env: Env): DynamicModule {
    return { module: WorkerModule, imports: core(env) };
  }
}
