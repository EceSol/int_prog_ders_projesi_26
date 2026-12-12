import { Inject, Injectable, Logger } from '@nestjs/common';
import { and, eq, isNull, not, sql } from 'drizzle-orm';
import { AuditService } from '../../common/audit/audit.service.js';
import { hasLiveJob, type JobAttempt, QueueService } from '../../common/queue/queue.service.js';
import { DB, type Db } from '../../db/client.js';
import { files, storageUsage } from '../../db/schema/index.js';
import { FileHooks } from './file-hooks.js';
import { FileScanner } from './file-scanner.js';
import { FileStorage } from './file-storage.js';

/** Karantinadaki dosyayı tarar. Yalnızca worker sürecinde çalışır. */
@Injectable()
export class FilesProcessor {
  private readonly logger = new Logger(FilesProcessor.name);

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly storage: FileStorage,
    private readonly scanner: FileScanner,
    private readonly audit: AuditService,
    private readonly queue: QueueService,
    private readonly hooks: FileHooks,
  ) {}

  async process({ fileId }: { fileId: string }, attempt: JobAttempt): Promise<void> {
    const [file] = await this.db.select().from(files).where(eq(files.id, fileId));
    // Reddedilmiş ama içeriği silinememiş olabilir (disk hatası, worker kapandı): silme yeniden denenir.
    if (file?.status === 'rejected') return this.storage.remove(file.storageKey);
    if (file?.status !== 'quarantined') return; // Daha önce taranmış ya da yok.

    let result;
    try {
      result = await this.scanner.scan(() => this.storage.read(file.storageKey));
    } catch (error) {
      const detail = error instanceof Error ? error.message.slice(0, 200) : 'Tarama yapılamadı';
      if (!attempt.isLast) throw error; // Kuyruk artan aralıklarla yeniden dener; dosya karantinada bekler.
      this.logger.warn({ fileId, detail }, 'Dosya taranamadı');
      await this.db
        .update(files)
        .set({ status: 'scan_failed', scanDetail: detail })
        .where(and(eq(files.id, fileId), eq(files.status, 'quarantined')));
      return;
    }

    if (!result.infected) {
      // Durum değişikliği ve dosyaya bağlı iş (örn. oyun zip'inin açılması) birlikte yazılır ya da hiç yazılmaz.
      await this.db.transaction(async (tx) => {
        const [row] = await tx
          .update(files)
          .set({ status: 'clean', scannedAt: sql`now()`, scanDetail: null })
          .where(and(eq(files.id, fileId), eq(files.status, 'quarantined')))
          .returning();
        if (row) await this.hooks.runClean(tx, row);
      });
      return;
    }

    // Zararlı: kayıt iz olarak kalır, içerik silinir, kullandığı alan sahibine geri verilir.
    const removed = await this.db.transaction(async (tx) => {
      const [row] = await tx
        .update(files)
        .set({
          status: 'rejected',
          scannedAt: sql`now()`,
          scanDetail: result.signature,
          deletedAt: sql`now()`,
        })
        .where(and(eq(files.id, fileId), eq(files.status, 'quarantined')))
        .returning();
      if (!row) return false;
      await this.hooks.runRejected(tx, row);
      await tx
        .update(storageUsage)
        .set({ usedBytes: sql`greatest(${storageUsage.usedBytes} - ${file.sizeBytes}, 0)` })
        .where(and(eq(storageUsage.eventId, file.eventId), eq(storageUsage.userId, file.ownerId)));
      await this.audit.record(tx, null, {
        action: 'file.rejected',
        entityType: 'file',
        entityId: file.id,
        eventId: file.eventId,
        details: { signature: result.signature },
      });
      return true;
    });
    if (removed) await this.storage.remove(file.storageKey); // Hata verirse iş yeniden denenir (yukarıdaki ilk kontrol).
  }

  /**
   * Saatlik süpürme. Tarama denemeleri tükenen dosyalar karantinaya geri alınır; işi kaybolan karantina dosyası
   * (worker son denemede kapandı) yeniden kuyruğa girer; reddedilip içeriği silinemeyen dosyada silme yeniden denenir.
   */
  async retryFailed(): Promise<void> {
    await this.db.transaction(async (tx) => {
      const noJob = not(hasLiveJob('file.scan', 'fileId', files.id));
      const orphaned = await tx
        .select({ id: files.id })
        .from(files)
        .where(
          and(
            eq(files.status, 'quarantined'),
            isNull(files.deletedAt),
            sql`${files.createdAt} < now() - interval '10 minutes'`,
            noJob,
          ),
        );
      // Reddedilen dosyanın içeriği hâlâ diskteyse silme yeniden denenir; silinmişse iş açılmaz (her saat boşuna
      // iş birikmesin). Bir hafta denenir, sonrası log'dan izlenir.
      const rejected = await tx
        .select({ id: files.id, storageKey: files.storageKey })
        .from(files)
        .where(and(eq(files.status, 'rejected'), sql`${files.deletedAt} > now() - interval '7 days'`, noJob));
      const leftovers = [];
      for (const file of rejected) if (await this.storage.exists(file.storageKey)) leftovers.push(file);
      for (const { id } of [...orphaned, ...leftovers])
        await this.queue.send(tx, 'file.scan', { fileId: id });
      const failed = await tx
        .update(files)
        .set({ status: 'quarantined', scanDetail: null })
        .where(and(eq(files.status, 'scan_failed'), isNull(files.deletedAt)))
        .returning({ id: files.id });
      for (const { id } of failed) await this.queue.send(tx, 'file.scan', { fileId: id });
    });
  }
}
