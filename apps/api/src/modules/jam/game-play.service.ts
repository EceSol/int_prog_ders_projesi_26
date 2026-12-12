import { Inject, Injectable } from '@nestjs/common';
import { and, eq, inArray } from 'drizzle-orm';
import type { Readable } from 'node:stream';
import { notFound } from '../../common/errors/app-error.js';
import { DB, type Db } from '../../db/client.js';
import { events, gameVersionFiles, gameVersions, games } from '../../db/schema/index.js';
import { FileStorage } from '../files/file-storage.js';
import { contentTypeOf } from './game-paths.js';

export interface PlayFile {
  stream: Readable;
  size: number;
  contentType: string;
}

/**
 * Tarayıcıda oynanan oyunun dosyaları. Yol, açılmış dosyalar tablosunda (sürüm + yol) aranır; diskte bir yola
 * çevrilmez, bu yüzden yol kaçışı mümkün değildir. Yalnızca YAYIMLANMIŞ sürüm sunulur: sürüm hazır, oyun yayında,
 * organizatör onaylamış ve etkinlik yayında ya da arşivde olmalı. Başka her durumda aynı cevap: 404.
 */
@Injectable()
export class GamePlayService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly storage: FileStorage,
  ) {}

  async open(versionId: string, path: string): Promise<PlayFile> {
    const [row] = await this.db
      .select({ key: gameVersionFiles.storageKey, size: gameVersionFiles.sizeBytes })
      .from(gameVersionFiles)
      .innerJoin(gameVersions, eq(gameVersions.id, gameVersionFiles.versionId))
      .innerJoin(games, eq(games.id, gameVersions.gameId))
      .innerJoin(events, eq(events.id, games.eventId))
      .where(
        and(
          eq(gameVersionFiles.versionId, versionId),
          eq(gameVersionFiles.path, path),
          eq(gameVersions.status, 'ready'),
          eq(gameVersions.isPlayableInBrowser, true),
          eq(gameVersions.isPublished, true),
          eq(games.status, 'published'),
          inArray(events.status, ['published', 'archived']),
        ),
      );
    if (!row) throw notFound('Dosya');
    return { stream: this.storage.read(row.key), size: row.size, contentType: contentTypeOf(path) };
  }
}
