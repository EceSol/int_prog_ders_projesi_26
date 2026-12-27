import { Inject, Injectable } from '@nestjs/common';
import { and, eq, inArray, isNull, ne, or, sql, sum } from 'drizzle-orm';
import { createHash, randomUUID } from 'node:crypto';
import type { Readable } from 'node:stream';
import type { Actor } from '../../common/access/access.js';
import { AuditService } from '../../common/audit/audit.service.js';
import { AppError, invalidState, notFound } from '../../common/errors/app-error.js';
import { QueueService } from '../../common/queue/queue.service.js';
import { DB, type Db, type Tx } from '../../db/client.js';
import { eventRoles, events, eventSettings, files, storageUsage } from '../../db/schema/index.js';
import {
  detectKind,
  extensionMatches,
  FILE_RULES,
  gameBuildLimit,
  mimeTypeOf,
  safeFileName,
  type UploadPurpose,
} from './file-rules.js';
import { FileStorage } from './file-storage.js';

/** Multer'ın bellekte tuttuğu yükleme. İstemcinin söylediği MIME türü bilerek kullanılmaz. */
export interface UploadedFileData {
  originalname: string;
  size: number;
  buffer: Buffer;
}

export interface StoredFile {
  id: string;
  eventId: string;
  purpose: UploadPurpose;
  status: 'quarantined';
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  /** Dosyanın sunucuya tamamen ulaştığı an (veritabanı saati). Son tarih kontrolü bununla yapılır. */
  receivedAt: Date;
}

const rejected = (message: string) => new AppError('FILE_REJECTED', message);

@Injectable()
export class FilesService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly storage: FileStorage,
    private readonly queue: QueueService,
    private readonly audit: AuditService,
  ) {}

  /**
   * Dosyayı denetler, diske yazar, kaydını karantinada açar ve taramaya gönderir.
   * attach verilirse dosya kaydıyla AYNI transaction'da çalışır (örn. transkripti başvuruya bağlamak);
   * attach hata verirse kayıt da disk dosyası da kalmaz.
   * prepare verilirse transaction'ın İLK adımı olarak çalışır (kota satırı kilitlenmeden önce): çağıran kendi
   * kilit sırasını (örn. önce etkinlik satırı) buradan başlatır. Hata verirse hiçbir şey kalmaz.
   */
  async store<T = undefined>(
    actor: Pick<Actor, 'userId' | 'requestId'>,
    input: {
      eventId: string;
      purpose: UploadPurpose;
      upload: UploadedFileData | undefined;
      prepare?: (tx: Tx, receivedAt: Date) => Promise<void>;
    },
    attach?: (tx: Tx, file: StoredFile) => Promise<T>,
  ): Promise<{ file: StoredFile; attached: T | undefined }> {
    const { eventId, purpose, prepare, upload } = input;
    if (!upload) throw rejected('Dosya seçilmedi ya da boş.');
    const { stored, attached } = await this.storeBatch(
      actor,
      { eventId, purpose, prepare, uploads: [upload] },
      attach ? (tx, [file]) => attach(tx, file!) : undefined,
    );
    return { file: stored[0]!, attached };
  }

  /** Bir gönderinin dosyaları, kota ve bağlı kayıtlarla tek transaction'da kaydedilir. */
  async storeBatch<T>(
    actor: Pick<Actor, 'userId' | 'requestId'>,
    input: {
      eventId: string;
      purpose: UploadPurpose;
      uploads: UploadedFileData[];
      prepare?: (tx: Tx, receivedAt: Date) => Promise<void>;
    },
    attach?: (tx: Tx, files: StoredFile[]) => Promise<T>,
  ): Promise<{ stored: StoredFile[]; attached: T | undefined }> {
    const receivedAt = await this.now();
    const { eventId, purpose, uploads } = input;
    const rule = FILE_RULES[purpose];
    const candidates = uploads.map((upload) => {
      if (upload.size === 0) throw rejected('Dosya seçilmedi ya da boş.');
      if (upload.size > rule.maxBytes) {
        throw new AppError('PAYLOAD_TOO_LARGE', `Dosya en fazla ${rule.maxBytes / 1024 / 1024} MB olabilir.`);
      }
      const kind = detectKind(upload.buffer);
      if (
        !kind ||
        !(rule.kinds as readonly string[]).includes(kind) ||
        !extensionMatches(kind, upload.originalname)
      ) {
        throw rejected(
          `Bu dosya türü kabul edilmiyor. İzin verilenler: ${rule.kinds.join(', ').toUpperCase()}.`,
        );
      }
      return { upload, kind, key: randomUUID() };
    });

    const written: string[] = [];
    try {
      for (const { key, upload } of candidates) {
        await this.storage.write(key, upload.buffer);
        written.push(key);
      }
      return await this.db.transaction(async (tx) => {
        await input.prepare?.(tx, receivedAt);
        const stored: StoredFile[] = [];
        for (const { key, upload, kind } of candidates) {
          await this.reserveSpace(tx, eventId, actor.userId, upload.size, purpose);
          const [row] = await tx
            .insert(files)
            .values({
              eventId,
              ownerId: actor.userId,
              purpose,
              area: rule.area,
              originalName: safeFileName(upload.originalname),
              storageKey: key,
              mimeType: mimeTypeOf(kind),
              sizeBytes: upload.size,
              sha256: createHash('sha256').update(upload.buffer).digest('hex'),
              receivedAt,
            })
            .returning();
          if (!row) throw new Error('Dosya kaydı dönmedi');
          await this.queue.send(tx, 'file.scan', { fileId: row.id });
          await this.audit.record(tx, actor, {
            action: 'file.uploaded',
            entityType: 'file',
            entityId: row.id,
            eventId,
            details: { purpose, sizeBytes: upload.size },
          });
          stored.push({
            id: row.id,
            eventId,
            purpose,
            status: 'quarantined',
            originalName: row.originalName,
            mimeType: row.mimeType,
            sizeBytes: row.sizeBytes,
            receivedAt,
          });
        }
        return { stored, attached: await attach?.(tx, stored) };
      });
    } catch (error) {
      for (const key of written) await this.storage.remove(key).catch(() => undefined);
      throw error;
    }
  }

  /**
   * Dosyayı yetkisi olana açar. Kayıt yoksa, silinmişse ya da kişinin yetkisi yoksa aynı cevap (404):
   * dışarıdan hangi dosyaların var olduğu anlaşılmaz. Başkasının transkriptine her bakış denetim kaydına düşer.
   */
  async open(
    actor: Actor,
    fileId: string,
  ): Promise<{ stream: Readable; mimeType: string; name: string; size: number }> {
    const [file] = await this.db
      .select()
      .from(files)
      .where(and(eq(files.id, fileId), isNull(files.deletedAt)));
    if (!file || !(await this.canRead(actor, file))) throw notFound('Dosya');
    if (file.status !== 'clean') throw invalidState('Dosya henüz güvenlik taramasından geçmedi.');
    if (file.ownerId !== actor.userId) {
      await this.db.transaction((tx) =>
        this.audit.record(tx, actor, {
          action: 'file.opened',
          entityType: 'file',
          entityId: file.id,
          eventId: file.eventId,
          details: { purpose: file.purpose },
        }),
      );
    }
    return {
      stream: this.storage.read(file.storageKey),
      mimeType: file.mimeType,
      name: file.originalName,
      size: file.sizeBytes,
    };
  }

  async eventImageStatus(eventId: string, fileId: string, purpose: 'theme_image' | 'sponsor_logo') {
    const [file] = await this.db
      .select({ status: files.status })
      .from(files)
      .where(
        and(
          eq(files.id, fileId),
          eq(files.eventId, eventId),
          eq(files.purpose, purpose),
          or(isNull(files.deletedAt), eq(files.status, 'rejected')),
        ),
      );
    if (!file) throw notFound('Dosya');
    return file;
  }

  /** Herkese açık alan: yalnızca taranmış, public alandaki ve etkinliği yayında/arşivde olan dosyalar. */
  async openPublic(fileId: string) {
    const [file] = await this.db
      .select({ file: files })
      .from(files)
      .innerJoin(events, eq(events.id, files.eventId))
      .where(
        and(
          eq(files.id, fileId),
          eq(files.area, 'public'),
          ne(files.purpose, 'media_photo'),
          eq(files.status, 'clean'),
          isNull(files.deletedAt),
          inArray(events.status, ['published', 'archived']),
        ),
      );
    if (!file) throw notFound('Dosya');
    return {
      stream: this.storage.read(file.file.storageKey),
      mimeType: file.file.mimeType,
      size: file.file.sizeBytes,
    };
  }

  /**
   * Okuma yetkisi. Sahibi kendi dosyasını görür (başvuru oturumuyla da). Öteki herkes tam oturumla gelmeli
   * ve dosyanın etkinliğinde organizatör olmalı ya da sistem yöneticisi olmalı.
   */
  private async canRead(actor: Actor, file: typeof files.$inferSelect): Promise<boolean> {
    if (file.purpose === 'media_photo') return false;
    if (file.ownerId === actor.userId) return true;
    if (actor.scope !== 'full') return false;
    if (actor.isAdmin) return true;
    const [role] = await this.db
      .select({ id: eventRoles.id })
      .from(eventRoles)
      .where(
        and(
          eq(eventRoles.eventId, file.eventId),
          eq(eventRoles.userId, actor.userId),
          eq(eventRoles.role, 'organizer'),
        ),
      );
    return Boolean(role);
  }

  /**
   * Kota: kişi başına ve etkinlik başına sınır. Etkinliğin ayar satırı kilitlenir; aynı anda gelen iki yükleme
   * sırayla hesaplanır ve toplam sınırı birlikte aşamaz.
   */
  private async reserveSpace(tx: Tx, eventId: string, userId: string, size: number, purpose: UploadPurpose) {
    const [settings] = await tx
      .select({
        user: eventSettings.userStorageLimitBytes,
        event: eventSettings.eventStorageLimitBytes,
        build: eventSettings.maxGameBuildBytes,
      })
      .from(eventSettings)
      .where(eq(eventSettings.eventId, eventId))
      .for('update');
    if (!settings) throw notFound('Etkinlik');
    const buildLimit = gameBuildLimit(settings.build);
    if (purpose === 'game_build' && size > buildLimit) {
      throw new AppError(
        'PAYLOAD_TOO_LARGE',
        'Oyun paketi en fazla ' + buildLimit / 1024 / 1024 + ' MB olabilir.',
      );
    }
    const [used] = await tx
      .select({ total: sum(storageUsage.usedBytes).mapWith(Number) })
      .from(storageUsage)
      .where(eq(storageUsage.eventId, eventId));
    if ((used?.total ?? 0) + size > settings.event) throw rejected('Etkinliğin depolama alanı doldu.');
    const [reserved] = await tx
      .insert(storageUsage)
      .values({ eventId, userId, usedBytes: size })
      .onConflictDoUpdate({
        target: [storageUsage.eventId, storageUsage.userId],
        set: { usedBytes: sql`${storageUsage.usedBytes} + ${size}` },
        setWhere: sql`${storageUsage.usedBytes} + ${size} <= ${settings.user}`,
      })
      .returning({ usedBytes: storageUsage.usedBytes });
    if (!reserved || reserved.usedBytes > settings.user) throw rejected('Depolama kotan doldu.');
  }

  private async now(): Promise<Date> {
    const { rows } = await this.db.execute<{ now: string }>(sql`select clock_timestamp() as now`);
    return new Date(rows[0]!.now);
  }
}
