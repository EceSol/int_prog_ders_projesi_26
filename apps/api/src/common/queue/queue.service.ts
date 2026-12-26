import { Inject, Injectable, Logger, type OnApplicationShutdown, type OnModuleInit } from '@nestjs/common';
import { type SQL, sql, type SQLWrapper } from 'drizzle-orm';
import { fromDrizzle, type JobWithMetadata, PgBoss, type SendOptions } from 'pg-boss';
import { ENV, type Env } from '../../config/env.js';
import type { Tx } from '../../db/client.js';

/** Kuyruklar ve taşıdıkları veri. İşlere kişisel veri değil yalnızca kayıt kimliği konur. */
export interface Jobs {
  'announcements.tick': Record<string, never>;
  'reminders.tick': Record<string, never>;
  'retention.tick': Record<string, never>;
  'email.send': { deliveryId: string };
  'email.close-abandoned': Record<string, never>;
  'file.scan': { fileId: string };
  'file.retry-failed': Record<string, never>;
  /** Taramadan geçen HTML5 oyun zip'ini açar (yalnızca worker). */
  'game.unpack': { versionId: string };
  'admission.tick': Record<string, never>;
  'invitation.remind': { invitationId: string; deadlineVersion: number };
}
export type JobName = keyof Jobs;

const QUEUES: Record<JobName, { retryLimit: number; retryDelay: number; retryBackoff: boolean }> = {
  'announcements.tick': { retryLimit: 0, retryDelay: 0, retryBackoff: false },
  'reminders.tick': { retryLimit: 0, retryDelay: 0, retryBackoff: false },
  'retention.tick': { retryLimit: 0, retryDelay: 0, retryBackoff: false },
  'email.send': { retryLimit: 6, retryDelay: 30, retryBackoff: true },
  'email.close-abandoned': { retryLimit: 0, retryDelay: 0, retryBackoff: false },
  // Tarayıcı geçici olarak kapalıysa (imza güncellemesi, yeniden başlatma) dosya karantinada bekler, iş yeniden denenir.
  'file.scan': { retryLimit: 8, retryDelay: 60, retryBackoff: true },
  'file.retry-failed': { retryLimit: 0, retryDelay: 0, retryBackoff: false },
  // Disk ya da veritabanı geçici olarak hata verirse zip yeniden açılmayı dener; zip'in kendisi kural dışıysa yeniden denenmez.
  'game.unpack': { retryLimit: 3, retryDelay: 30, retryBackoff: true },
  'admission.tick': { retryLimit: 0, retryDelay: 0, retryBackoff: false },
  'invitation.remind': { retryLimit: 3, retryDelay: 60, retryBackoff: true },
};

/** Koşul: bu kayıt için kuyrukta bekleyen, süren ya da yeniden denenecek bir iş var. */
export const hasLiveJob = <N extends JobName>(name: N, key: keyof Jobs[N] & string, id: SQLWrapper): SQL =>
  sql`exists (
    select 1 from pgboss.job
    where name = ${name} and data ->> ${key}::text = ${id}::text
      and state not in ('completed', 'cancelled', 'failed'))`;

/** pg-boss: iş kuyruğu aynı PostgreSQL'de durur, ayrı bir Redis/RabbitMQ gerekmez. */
@Injectable()
export class QueueService implements OnModuleInit, OnApplicationShutdown {
  private readonly logger = new Logger(QueueService.name);
  private readonly boss: PgBoss;

  constructor(@Inject(ENV) env: Env) {
    this.boss = new PgBoss({ connectionString: env.DATABASE_URL, schema: 'pgboss', max: 5 });
    this.boss.on('error', (error) => this.logger.error({ err: error }, 'Kuyruk hatası'));
  }

  async onModuleInit() {
    await this.boss.start();
    for (const [name, options] of Object.entries(QUEUES)) await this.boss.createQueue(name, options);
  }

  async onApplicationShutdown() {
    await this.boss.stop({ graceful: true });
  }

  /** İşi, çağıranın transaction'ı içinde kuyruğa yazar: transaction geri alınırsa iş de hiç oluşmaz. */
  async send<N extends JobName>(tx: Tx, name: N, data: Jobs[N], options: SendOptions = {}) {
    await this.boss.send(name, data, { ...options, db: fromDrizzle(tx, sql) });
  }

  /** Yalnızca worker sürecinden çağrılır. */
  async work<N extends JobName>(name: N, handler: (data: Jobs[N], attempt: JobAttempt) => Promise<void>) {
    const options = { includeMetadata: true, pollingIntervalSeconds: 2 } as const;
    await this.boss.work(name, options, async (jobs: JobWithMetadata<Jobs[N]>[]) => {
      for (const job of jobs) await handler(job.data, { isLast: job.retryCount >= job.retryLimit });
    });
  }

  /** Zamanlı iş. Kaç worker çalışırsa çalışsın her seferinde bir kez yürür. */
  async schedule<N extends JobName>(name: N, cron: string, handler: () => Promise<void>) {
    await this.work(name, handler);
    await this.boss.schedule(name, cron, {}, { tz: 'Europe/Istanbul' });
  }
}

export interface JobAttempt {
  /** Bu deneme de başarısız olursa kuyruk bir daha denemeyecek. */
  isLast: boolean;
}
