import { Inject, Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import type { Readable } from 'node:stream';
import { AuditService } from '../../common/audit/audit.service.js';
import { type JobAttempt, QueueService } from '../../common/queue/queue.service.js';
import { DB, type Db, type Tx } from '../../db/client.js';
import { files, gameVersionFiles, gameVersions } from '../../db/schema/index.js';
import { FileHooks, type ScannedFile } from '../files/file-hooks.js';
import { FileStorage } from '../files/file-storage.js';
import { ArchiveError, extractEntry, listArchive } from './game-archive.js';

const REJECTED_BY_SCAN = 'Güvenlik taraması dosyada zararlı içerik buldu; sürüm geçersiz.';
const FAILED = 'Oyun işlenemedi. Zip’i yeniden yükle; sorun sürerse organizatöre haber ver.';

async function readAll(stream: Readable): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks);
}

/**
 * HTML5 oyun zip'inin yaşam döngüsü: taramadan geçince açılır (worker), kural dışıysa sürüm geçersiz olur.
 * Zip yalnızca TARAMADAN SONRA açılır; açılan dosyalar hiçbir zaman çalıştırılmaz, yalnızca statik dosya olarak
 * saklanır ve oyun yolundan (GamePlayController) sunulur. Zip-slip ve zip bombası denetimi game-archive.ts'te.
 */
@Injectable()
export class GameBuildService implements OnModuleInit {
  private readonly logger = new Logger(GameBuildService.name);

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly hooks: FileHooks,
    private readonly queue: QueueService,
    private readonly storage: FileStorage,
    private readonly audit: AuditService,
  ) {}

  onModuleInit() {
    // Dosya durumunu değiştiren transaction'ın içinde çalışırlar: iş yalnızca dosya gerçekten temizlendiyse oluşur.
    this.hooks.onClean('game_build', (tx, file) => this.enqueue(tx, file));
    this.hooks.onRejected('game_build', (tx, file) => this.reject(tx, file));
  }

  private async enqueue(tx: Tx, file: ScannedFile) {
    const [version] = await tx
      .select({ id: gameVersions.id })
      .from(gameVersions)
      .where(and(eq(gameVersions.buildFileId, file.id), eq(gameVersions.status, 'processing')));
    if (version) await this.queue.send(tx, 'game.unpack', { versionId: version.id });
  }

  /** Tarama zararlı buldu: sürüm geçersiz olur, kesinleştirilmişse kesinleştirme kalkar. */
  private async reject(tx: Tx, file: ScannedFile) {
    const [version] = await tx
      .update(gameVersions)
      .set({ status: 'invalid', statusDetail: REJECTED_BY_SCAN, isFinal: false })
      .where(and(eq(gameVersions.buildFileId, file.id), eq(gameVersions.status, 'processing')))
      .returning({ id: gameVersions.id, eventId: gameVersions.eventId });
    if (version) {
      await this.audit.record(tx, null, {
        action: 'game.version_invalidated',
        entityType: 'game_version',
        entityId: version.id,
        eventId: version.eventId,
        details: { cause: 'scan_rejected' },
      });
    }
  }

  private async invalidate(versionId: string, eventId: string, detail: string) {
    await this.db.transaction(async (tx) => {
      const [row] = await tx
        .update(gameVersions)
        .set({ status: 'invalid', statusDetail: detail, isFinal: false, isPlayableInBrowser: false })
        .where(and(eq(gameVersions.id, versionId), eq(gameVersions.status, 'processing')))
        .returning({ id: gameVersions.id });
      if (!row) return;
      await this.audit.record(tx, null, {
        action: 'game.version_invalidated',
        entityType: 'game_version',
        entityId: versionId,
        eventId,
        details: { cause: 'unpack_failed', detail },
      });
    });
  }

  /**
   * Zip'i açar. Önce dizinin tamamı denetlenir (hiçbir şey yazılmadan), sonra dosyalar tek tek açılıp depoya
   * rastgele anahtarlarla yazılır; hepsi başarılıysa tek transaction'da kaydedilir ve sürüm "hazır" olur.
   * Herhangi bir adımda hata olursa yazılan dosyalar silinir. Kural dışı zip yeniden denenmez (sürüm geçersiz);
   * geçici bir hata (disk, veritabanı) kuyruğun yeniden denemesine bırakılır, son denemede sürüm geçersiz olur.
   */
  async unpack({ versionId }: { versionId: string }, attempt: JobAttempt): Promise<void> {
    const [row] = await this.db
      .select({ version: gameVersions, file: files })
      .from(gameVersions)
      .innerJoin(files, eq(files.id, gameVersions.buildFileId))
      .where(eq(gameVersions.id, versionId));
    if (row?.version.status !== 'processing') return; // Daha önce işlenmiş ya da yok.
    const { version, file } = row;
    if (file.status !== 'clean') return; // Tarama bitmeden açılmaz.

    const written: { path: string; key: string; size: number }[] = [];
    const cleanup = () =>
      Promise.all(written.map(({ key }) => this.storage.remove(key).catch(() => undefined)));
    try {
      const zip = await readAll(this.storage.read(file.storageKey));
      const listing = listArchive(zip);
      for (const entry of listing.entries) {
        const data = await extractEntry(zip, entry);
        const key = randomUUID();
        await this.storage.write(key, data);
        written.push({ path: entry.path, key, size: data.length });
      }
      await this.db.transaction(async (tx) => {
        const [locked] = await tx
          .select({ id: gameVersions.id })
          .from(gameVersions)
          .where(and(eq(gameVersions.id, versionId), eq(gameVersions.status, 'processing')))
          .for('update');
        if (!locked) throw new ArchiveError('Sürüm artık işlenmiyor.');
        for (let from = 0; from < written.length; from += 500) {
          await tx.insert(gameVersionFiles).values(
            written.slice(from, from + 500).map(({ path, key, size }) => ({
              eventId: version.eventId,
              versionId,
              path,
              storageKey: key,
              sizeBytes: size,
            })),
          );
        }
        await tx
          .update(gameVersions)
          .set({ status: 'ready', isPlayableInBrowser: true, statusDetail: null })
          .where(eq(gameVersions.id, versionId));
        await this.audit.record(tx, null, {
          action: 'game.build_unpacked',
          entityType: 'game_version',
          entityId: versionId,
          eventId: version.eventId,
          details: { files: written.length, bytes: listing.totalBytes },
        });
      });
    } catch (error) {
      await cleanup();
      if (error instanceof ArchiveError) {
        await this.invalidate(versionId, version.eventId, error.message);
        return; // Zip'in kendisi kural dışı: yeniden denemek aynı sonucu verir.
      }
      if (!attempt.isLast) throw error;
      this.logger.warn(
        { versionId, err: error instanceof Error ? error.message : 'bilinmeyen' },
        'Oyun açılamadı',
      );
      await this.invalidate(versionId, version.eventId, FAILED);
    }
  }
}
