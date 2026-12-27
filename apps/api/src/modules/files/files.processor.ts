import { Inject, Injectable, Logger } from '@nestjs/common';
import { and, eq, exists, isNull, ne, not, or, sql } from 'drizzle-orm';
import { buffer } from 'node:stream/consumers';
import { AuditService } from '../../common/audit/audit.service.js';
import { AppError } from '../../common/errors/app-error.js';
import { hasLiveJob, type JobAttempt, QueueService } from '../../common/queue/queue.service.js';
import { DB, type Db, type Tx } from '../../db/client.js';
import { events, files, mediaPhotos, storageUsage } from '../../db/schema/index.js';
import { lockEventForWrite } from '../events/event-lock.js';
import { mediaPhotoVariants } from '../media/media-photo.js';
import { FileHooks, type ScannedFile } from './file-hooks.js';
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
    if (file?.status === 'rejected' || (file?.purpose === 'media_photo' && file.status === 'clean')) {
      return this.storage.remove(file.storageKey);
    }
    if (file?.status !== 'quarantined' || file.deletedAt) return;

    const media = file.purpose === 'media_photo';
    if (media && !(await this.mediaEventOpen(file.eventId))) return;
    let result;
    try {
      result = await this.scanner.scan(() => this.storage.read(file.storageKey));
    } catch (error) {
      const detail = error instanceof Error ? error.message.slice(0, 200) : 'Tarama yapılamadı';
      if (!attempt.isLast) throw error;
      this.logger.warn({ fileId, detail }, 'Dosya taranamadı');
      await this.db.transaction(async (tx) => {
        if (media && !(await this.lockMediaEvent(tx, file.eventId))) return;
        await tx.update(files).set({ status: 'scan_failed', scanDetail: detail }).where(this.pending(fileId));
      });
      return;
    }

    let signature = result.infected ? result.signature : null;
    let variants: Awaited<ReturnType<typeof mediaPhotoVariants>> | undefined;
    if (media && signature === null) {
      const original = await buffer(this.storage.read(file.storageKey));
      try {
        variants = await mediaPhotoVariants(original);
      } catch {
        signature = 'Görsel okunamadı veya piksel sınırını aştı.';
      }
    }

    if (signature === null) {
      const cleaned = await this.db.transaction(async (tx) => {
        if (media && !(await this.lockMediaEvent(tx, file.eventId))) return false;
        const [row] = await tx
          .update(files)
          .set({ status: 'clean', scannedAt: sql`now()`, scanDetail: null })
          .where(this.pending(fileId))
          .returning();
        if (!row) return false;
        if (variants) await this.saveVariants(tx, row, variants);
        await this.hooks.runClean(tx, row);
        return true;
      });
      if (cleaned && media) await this.storage.remove(file.storageKey);
      return;
    }

    const removed = await this.db.transaction(async (tx) => {
      if (media && !(await this.lockMediaEvent(tx, file.eventId))) return false;
      const [row] = await tx
        .update(files)
        .set({
          status: 'rejected',
          scannedAt: sql`now()`,
          scanDetail: signature,
          deletedAt: sql`now()`,
        })
        .where(this.pending(fileId))
        .returning();
      if (!row) return false;
      if (media) {
        const [photo] = await tx.select().from(mediaPhotos).where(eq(mediaPhotos.fileId, fileId));
        if (photo) {
          await this.storage.remove(photo.smallKey);
          await this.storage.remove(photo.mediumKey);
        }
      }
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
        details: { signature },
      });
      return true;
    });
    if (removed) await this.storage.remove(file.storageKey);
  }

  private pending(fileId: string) {
    return and(eq(files.id, fileId), eq(files.status, 'quarantined'), isNull(files.deletedAt));
  }

  private async mediaEventOpen(eventId: string) {
    const [event] = await this.db
      .select({ status: events.status })
      .from(events)
      .where(eq(events.id, eventId));
    return event?.status !== 'archived';
  }

  private async lockMediaEvent(tx: Tx, eventId: string) {
    try {
      await lockEventForWrite(tx, eventId);
      return true;
    } catch (error) {
      if (error instanceof AppError && error.code === 'INVALID_STATE') return false;
      throw error;
    }
  }

  private async saveVariants(
    tx: Tx,
    file: ScannedFile,
    { small, medium }: Awaited<ReturnType<typeof mediaPhotoVariants>>,
  ) {
    const [photo] = await tx.select().from(mediaPhotos).where(eq(mediaPhotos.fileId, file.id));
    if (!photo) throw new Error('Gönderi fotoğrafı kaydı bulunamadı');
    // Sabit anahtarlar, işlem geri alınırsa yeniden denemede yarım kopyaların yerine yazılır.
    await this.storage.remove(photo.smallKey);
    await this.storage.remove(photo.mediumKey);
    await this.storage.write(photo.smallKey, small.data);
    await this.storage.write(photo.mediumKey, medium.data);
    await tx
      .update(mediaPhotos)
      .set({
        smallWidth: small.info.width,
        smallHeight: small.info.height,
        width: medium.info.width,
        height: medium.info.height,
      })
      .where(eq(mediaPhotos.fileId, file.id));
  }

  /**
   * Saatlik süpürme. Tarama denemeleri tükenen dosyalar karantinaya geri alınır; işi kaybolan karantina dosyası
   * (worker son denemede kapandı) yeniden kuyruğa girer; reddedilip içeriği silinemeyen dosyada silme yeniden denenir.
   */
  async retryFailed(): Promise<void> {
    await this.db.transaction(async (tx) => {
      const noJob = not(hasLiveJob('file.scan', 'fileId', files.id));
      const writable = or(
        ne(files.purpose, 'media_photo'),
        exists(
          tx
            .select({ id: events.id })
            .from(events)
            .where(and(eq(events.id, files.eventId), ne(events.status, 'archived'))),
        ),
      );
      const orphaned = await tx
        .select({ id: files.id })
        .from(files)
        .where(
          and(
            eq(files.status, 'quarantined'),
            isNull(files.deletedAt),
            sql`${files.createdAt} < now() - interval '10 minutes'`,
            writable,
            noJob,
          ),
        );
      // Reddedilen dosyanın içeriği hâlâ diskteyse silme yeniden denenir; silinmişse iş açılmaz (her saat boşuna
      // iş birikmesin). Bir hafta denenir, sonrası log'dan izlenir.
      const discardable = await tx
        .select({ id: files.id, storageKey: files.storageKey })
        .from(files)
        .where(
          and(
            or(
              and(eq(files.status, 'rejected'), sql`${files.deletedAt} > now() - interval '7 days'`),
              and(
                eq(files.purpose, 'media_photo'),
                eq(files.status, 'clean'),
                isNull(files.deletedAt),
                sql`${files.scannedAt} > now() - interval '7 days'`,
              ),
            ),
            noJob,
          ),
        );
      const leftovers = [];
      for (const file of discardable) if (await this.storage.exists(file.storageKey)) leftovers.push(file);
      for (const { id } of [...orphaned, ...leftovers])
        await this.queue.send(tx, 'file.scan', { fileId: id });
      const failed = await tx
        .update(files)
        .set({ status: 'quarantined', scanDetail: null })
        .where(
          and(eq(files.status, 'scan_failed'), ne(files.purpose, 'media_photo'), isNull(files.deletedAt)),
        )
        .returning({ id: files.id });
      for (const { id } of failed) await this.queue.send(tx, 'file.scan', { fileId: id });
    });
    const mediaFailed = await this.db
      .select({ id: files.id, eventId: files.eventId })
      .from(files)
      .innerJoin(events, eq(events.id, files.eventId))
      .where(
        and(
          eq(files.status, 'scan_failed'),
          eq(files.purpose, 'media_photo'),
          isNull(files.deletedAt),
          ne(events.status, 'archived'),
        ),
      );
    for (const file of mediaFailed) {
      await this.db.transaction(async (tx) => {
        if (!(await this.lockMediaEvent(tx, file.eventId))) return;
        const [row] = await tx
          .update(files)
          .set({ status: 'quarantined', scanDetail: null })
          .where(and(eq(files.id, file.id), eq(files.status, 'scan_failed'), isNull(files.deletedAt)))
          .returning({ id: files.id });
        if (row) await this.queue.send(tx, 'file.scan', { fileId: row.id });
      });
    }
  }
}
