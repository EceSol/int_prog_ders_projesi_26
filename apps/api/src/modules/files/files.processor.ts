import { Inject, Injectable, Logger } from '@nestjs/common';
import { and, eq, sql } from 'drizzle-orm';
import { AuditService } from '../../common/audit/audit.service.js';
import type { JobAttempt } from '../../common/queue/queue.service.js';
import { DB, type Db } from '../../db/client.js';
import { files, storageUsage } from '../../db/schema/index.js';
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
  ) {}

  async process({ fileId }: { fileId: string }, attempt: JobAttempt): Promise<void> {
    const [file] = await this.db
      .select()
      .from(files)
      .where(and(eq(files.id, fileId), eq(files.status, 'quarantined')));
    if (!file) return; // Daha önce taranmış ya da silinmiş.

    let result;
    try {
      result = await this.scanner.scan(this.storage.read(file.storageKey));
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
      await this.db
        .update(files)
        .set({ status: 'clean', scannedAt: sql`now()`, scanDetail: null })
        .where(and(eq(files.id, fileId), eq(files.status, 'quarantined')));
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
        .returning({ id: files.id });
      if (!row) return false;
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
    if (removed) await this.storage.remove(file.storageKey);
  }
}
