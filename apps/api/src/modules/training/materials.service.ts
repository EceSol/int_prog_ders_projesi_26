import type { MaterialInput, MaterialUploadQuery } from '@gamejam/shared';
import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq } from 'drizzle-orm';
import type { Readable } from 'node:stream';
import type { Actor, EventContext } from '../../common/access/access.js';
import { invalidState, notFound } from '../../common/errors/app-error.js';
import { DB, type Db } from '../../db/client.js';
import { files, trainingMaterials, users } from '../../db/schema/index.js';
import { FileStorage } from '../files/file-storage.js';
import { FilesService, type UploadedFileData } from '../files/files.service.js';
import { assertCanManage, loadTraining } from './training-access.js';

/**
 * Eğitim materyali: metin, bağlantı ya da dosya. Ekleyebilen organizatör ve eğitimin ekibidir; etkinliğin
 * katılımcıları ve ekibi görür. Dosyanın okuma yetkisi burada verilir (dosya modülünün genel indirme ucu yalnızca
 * sahibine ve organizatöre açıktır): dosya temiz taranmış, silinmemiş ve bu eğitimin materyali olmak zorunda.
 */
@Injectable()
export class MaterialsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly files: FilesService,
    private readonly storage: FileStorage,
  ) {}

  async list(event: EventContext, trainingId: string) {
    await loadTraining(this.db, event.id, trainingId);
    const rows = await this.db
      .select({
        id: trainingMaterials.id,
        kind: trainingMaterials.kind,
        title: trainingMaterials.title,
        body: trainingMaterials.body,
        url: trainingMaterials.url,
        createdAt: trainingMaterials.createdAt,
        uploaderName: users.name,
        fileId: files.id,
        fileName: files.originalName,
        fileSize: files.sizeBytes,
        fileStatus: files.status,
        fileDeletedAt: files.deletedAt,
      })
      .from(trainingMaterials)
      .innerJoin(users, eq(users.id, trainingMaterials.uploadedBy))
      .leftJoin(files, eq(files.id, trainingMaterials.fileId))
      .where(and(eq(trainingMaterials.trainingId, trainingId), eq(trainingMaterials.eventId, event.id)))
      .orderBy(desc(trainingMaterials.createdAt), desc(trainingMaterials.id));
    return rows.map(({ fileId, fileName, fileSize, fileStatus, fileDeletedAt, ...material }) => ({
      ...material,
      file: fileId
        ? {
            name: fileName,
            sizeBytes: fileSize,
            /** Tarama bitmeden indirilemez; arayüz "taranıyor" der. */
            ready: fileStatus === 'clean' && fileDeletedAt === null,
          }
        : null,
    }));
  }

  async add(actor: Actor, event: EventContext, trainingId: string, input: MaterialInput) {
    await assertCanManage(this.db, actor, event, trainingId);
    await loadTraining(this.db, event.id, trainingId);
    const [row] = await this.db
      .insert(trainingMaterials)
      .values({
        eventId: event.id,
        trainingId,
        kind: input.kind,
        title: input.title,
        body: input.body ?? null,
        url: input.url ?? null,
        uploadedBy: actor.userId,
      })
      .returning({ id: trainingMaterials.id });
    return row;
  }

  /** Dosya, kaydıyla aynı transaction'da materyale bağlanır: bağlanamazsa dosya da kalmaz. */
  async upload(
    actor: Actor,
    event: EventContext,
    trainingId: string,
    query: MaterialUploadQuery,
    upload: UploadedFileData | undefined,
  ) {
    await assertCanManage(this.db, actor, event, trainingId);
    await loadTraining(this.db, event.id, trainingId);
    const { file, attached } = await this.files.store(
      actor,
      { eventId: event.id, purpose: 'training_material', upload },
      async (tx, stored) => {
        const [row] = await tx
          .insert(trainingMaterials)
          .values({
            eventId: event.id,
            trainingId,
            kind: query.kind,
            title: query.title,
            uploadedBy: actor.userId,
            fileId: stored.id,
          })
          .returning({ id: trainingMaterials.id });
        return row;
      },
    );
    return { id: attached?.id, fileId: file.id };
  }

  async openFile(
    event: EventContext,
    trainingId: string,
    materialId: string,
  ): Promise<{ stream: Readable; mimeType: string; name: string; size: number }> {
    const [row] = await this.db
      .select({ file: files })
      .from(trainingMaterials)
      .innerJoin(files, eq(files.id, trainingMaterials.fileId))
      .where(
        and(
          eq(trainingMaterials.id, materialId),
          eq(trainingMaterials.trainingId, trainingId),
          eq(trainingMaterials.eventId, event.id),
        ),
      );
    if (!row || row.file.deletedAt) throw notFound('Dosya');
    if (row.file.status !== 'clean') throw invalidState('Dosya henüz güvenlik taramasından geçmedi.');
    return {
      stream: this.storage.read(row.file.storageKey),
      mimeType: row.file.mimeType,
      name: row.file.originalName,
      size: row.file.sizeBytes,
    };
  }
}
