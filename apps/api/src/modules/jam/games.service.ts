import {
  MAX_GAME_SCREENSHOTS,
  MAX_GAME_VERSIONS,
  type SaveGameInput,
  type SubmitLinkVersionInput,
} from '@gamejam/shared';
import { Inject, Injectable } from '@nestjs/common';
import { and, count, eq, max, sql } from 'drizzle-orm';
import { randomBytes } from 'node:crypto';
import type { Actor } from '../../common/access/access.js';
import { AuditService } from '../../common/audit/audit.service.js';
import { conflict, forbidden, invalidState, notFound } from '../../common/errors/app-error.js';
import { databaseNow } from '../../common/time.js';
import { DB, type Db, type Tx } from '../../db/client.js';
import { gameScreenshots, gameVersions, games, teams } from '../../db/schema/index.js';
import { lockEventForWrite } from '../events/event-lock.js';
import { FilesService, type UploadedFileData } from '../files/files.service.js';
import { slugify } from './game-slug.js';
import {
  type ActiveTeam,
  deadlineError,
  effectiveDeadline,
  findActiveTeam,
  type JamRow,
  loadJam,
} from './jam-rules.js';

type Game = typeof games.$inferSelect;

/** Bir takım isteğinin kilitler altında okunmuş hali. */
interface Scope {
  jam: JamRow;
  team: ActiveTeam;
  game: Game | undefined;
  deadline: Date;
  now: Date;
}

/**
 * Takımın oyun kaydı, ekran görüntüleri ve sürüm teslimi; organizatörün yayın onayı (yönerge §12, testler 12, 13).
 *
 * - Yalnızca takımın ETKİN üyesi yazabilir. Üyelik her istekte, kilitler alındıktan sonra veritabanından okunur:
 *   takımdan ayrılan kişi bir sonraki istekte yetkisini kaybeder (test 12).
 * - Kilit sırası: etkinlik → jam → takım → oyun. Son tarih kontrolü etkinlik satırı kilitlendikten SONRA, o anda
 *   geçerli son tarihle yapılır; süre uzatması ya da takvim değişikliği ile yarışmaz (test 13).
 * - Son tarihten sonra takım hiçbir şeyi (kayıt, görsel, sürüm, kesinleştirme) değiştiremez. Yalnızca organizatör
 *   süre uzatabilir.
 * - Teslim anı: dosya yüklenen teslimde dosyanın sunucuya TAMAMEN ulaştığı an (kayıtlı, files.received_at);
 *   kilitte ya da taramada geçen süre takımın aleyhine işlemez. Bağlantıyla teslimde kilit sonrası veritabanı saati.
 */
@Injectable()
export class GamesService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly files: FilesService,
    private readonly audit: AuditService,
  ) {}

  // ---------------------------------------------------------------- kilit sırası ve ortak denetimler

  private async enter(tx: Tx, actor: Actor, eventId: string): Promise<Scope> {
    await lockEventForWrite(tx, eventId);
    const jam = await loadJam(tx, eventId);
    if (!jam) throw invalidState('Jam takvimi henüz girilmedi.');
    const first = await findActiveTeam(tx, actor.userId, eventId);
    if (!first) throw forbidden();
    await tx.select({ id: teams.id }).from(teams).where(eq(teams.id, first.teamId)).for('no key update');
    // Takım kilitlendikten sonra üyelik yeniden okunur: bu arada ayrılan kişi yazamaz.
    const team = await findActiveTeam(tx, actor.userId, eventId);
    if (!team || team.teamId !== first.teamId) throw forbidden();
    const [game] = await tx.select().from(games).where(eq(games.teamId, team.teamId)).for('no key update');
    const { deadline } = await effectiveDeadline(tx, eventId, team.teamId, jam);
    return { jam, team, game, deadline, now: await databaseNow(tx) };
  }

  private assertBeforeDeadline(scope: Scope, at: Date) {
    if (at > scope.deadline) throw deadlineError(scope.deadline);
  }

  /** Sürüm teslimi jam başlayınca açılır (tema açıklanmadan hazır oyun yüklenemez). */
  private assertStarted(scope: Scope, at: Date) {
    if (at < scope.jam.startsAt) throw invalidState('Teslim, jam başladığında açılır.');
  }

  private requireGame(scope: Scope): Game {
    if (!scope.game) throw invalidState('Önce oyun kaydını oluştur.');
    return scope.game;
  }

  // ---------------------------------------------------------------- oyun kaydı

  async save(actor: Actor, eventId: string, input: SaveGameInput) {
    return this.db.transaction(async (tx) => {
      const scope = await this.enter(tx, actor, eventId);
      this.assertBeforeDeadline(scope, scope.now);
      if (scope.game) {
        await tx.update(games).set(input).where(eq(games.id, scope.game.id));
        await this.audit.record(tx, actor, {
          action: 'game.updated',
          entityType: 'game',
          entityId: scope.game.id,
          eventId,
        });
        return { id: scope.game.id, slug: scope.game.slug };
      }
      const slug = `${slugify(input.title) || 'oyun'}-${randomBytes(4).toString('hex')}`;
      const [created] = await tx
        .insert(games)
        .values({ ...input, eventId, teamId: scope.team.teamId, slug })
        .returning({ id: games.id, slug: games.slug });
      if (!created) throw new Error('Oyun kaydı dönmedi');
      await this.audit.record(tx, actor, {
        action: 'game.created',
        entityType: 'game',
        entityId: created.id,
        eventId,
      });
      return created;
    });
  }

  // ---------------------------------------------------------------- ekran görüntüleri

  /**
   * Ekran görüntüsü yükler. Dosya, güvenlik taramasından geçene kadar yalnızca takıma "taranıyor" görünür.
   * Kilitler dosya kotasından ÖNCE alınır (FilesService.store prepare); son tarih dosyanın ulaştığı ana göre denetlenir.
   */
  async addScreenshot(actor: Actor, eventId: string, upload: UploadedFileData | undefined) {
    let scope: Scope | undefined;
    const { file } = await this.files.store(
      actor,
      {
        eventId,
        purpose: 'game_image',
        upload,
        prepare: async (tx, receivedAt) => {
          scope = await this.enter(tx, actor, eventId);
          const game = this.requireGame(scope);
          this.assertBeforeDeadline(scope, receivedAt);
          const [row] = await tx
            .select({ total: count() })
            .from(gameScreenshots)
            .where(eq(gameScreenshots.gameId, game.id));
          if ((row?.total ?? 0) >= MAX_GAME_SCREENSHOTS) {
            throw conflict(`Bir oyuna en fazla ${MAX_GAME_SCREENSHOTS} ekran görüntüsü eklenebilir.`);
          }
        },
      },
      async (tx, stored) => {
        const game = this.requireGame(scope!);
        const [last] = await tx
          .select({ position: max(gameScreenshots.position) })
          .from(gameScreenshots)
          .where(eq(gameScreenshots.gameId, game.id));
        await tx.insert(gameScreenshots).values({
          eventId,
          gameId: game.id,
          fileId: stored.id,
          position: (last?.position ?? -1) + 1,
        });
        await this.audit.record(tx, actor, {
          action: 'game.screenshot_added',
          entityType: 'game',
          entityId: game.id,
          eventId,
          details: { fileId: stored.id },
        });
      },
    );
    return { fileId: file.id, status: file.status };
  }

  async removeScreenshot(actor: Actor, eventId: string, fileId: string) {
    return this.db.transaction(async (tx) => {
      const scope = await this.enter(tx, actor, eventId);
      const game = this.requireGame(scope);
      this.assertBeforeDeadline(scope, scope.now);
      const removed = await tx
        .delete(gameScreenshots)
        .where(and(eq(gameScreenshots.gameId, game.id), eq(gameScreenshots.fileId, fileId)))
        .returning({ fileId: gameScreenshots.fileId });
      if (removed.length === 0) throw notFound('Ekran görüntüsü');
      await this.audit.record(tx, actor, {
        action: 'game.screenshot_removed',
        entityType: 'game',
        entityId: game.id,
        eventId,
        details: { fileId },
      });
      return { fileId };
    });
  }

  // ---------------------------------------------------------------- sürüm teslimi

  private async nextVersion(tx: Tx, game: Game) {
    const [row] = await tx
      .select({ last: max(gameVersions.version), total: count() })
      .from(gameVersions)
      .where(eq(gameVersions.gameId, game.id));
    if ((row?.total ?? 0) >= MAX_GAME_VERSIONS) {
      throw conflict(`Bir oyunun en fazla ${MAX_GAME_VERSIONS} sürümü olabilir.`);
    }
    return (row?.last ?? 0) + 1;
  }

  /** İndirme bağlantısıyla teslim. Anlık: tarama ve açma yok, sürüm hemen hazırdır. */
  async submitLink(actor: Actor, eventId: string, input: SubmitLinkVersionInput) {
    return this.db.transaction(async (tx) => {
      const scope = await this.enter(tx, actor, eventId);
      const game = this.requireGame(scope);
      this.assertStarted(scope, scope.now);
      this.assertBeforeDeadline(scope, scope.now);
      const version = await this.nextVersion(tx, game);
      const [row] = await tx
        .insert(gameVersions)
        .values({
          eventId,
          gameId: game.id,
          version,
          status: 'ready',
          downloadUrl: input.downloadUrl,
          notes: input.notes,
          submittedBy: actor.userId,
          submittedAt: scope.now,
        })
        .returning({
          id: gameVersions.id,
          version: gameVersions.version,
          submittedAt: gameVersions.submittedAt,
        });
      if (!row) throw new Error('Sürüm kaydı dönmedi');
      await this.audit.record(tx, actor, {
        action: 'game.version_submitted',
        entityType: 'game_version',
        entityId: row.id,
        eventId,
        details: { gameId: game.id, version, kind: 'link' },
      });
      return row;
    });
  }

  /**
   * HTML5 oyun zip'iyle teslim. Zip karantinada taranır, temiz çıkarsa worker açar; o zamana kadar sürüm
   * "işleniyor"dur. Taramanın sonradan bitmesi teslimi geciktirmez: teslim anı dosyanın ulaştığı andır.
   */
  async submitBuild(actor: Actor, eventId: string, upload: UploadedFileData | undefined) {
    let scope: Scope | undefined;
    const { attached } = await this.files.store(
      actor,
      {
        eventId,
        purpose: 'game_build',
        upload,
        prepare: async (tx, receivedAt) => {
          scope = await this.enter(tx, actor, eventId);
          this.requireGame(scope);
          this.assertStarted(scope, receivedAt);
          this.assertBeforeDeadline(scope, receivedAt);
        },
      },
      async (tx, stored) => {
        const game = this.requireGame(scope!);
        const version = await this.nextVersion(tx, game);
        const [row] = await tx
          .insert(gameVersions)
          .values({
            eventId,
            gameId: game.id,
            version,
            status: 'processing',
            buildFileId: stored.id,
            submittedBy: actor.userId,
            submittedAt: stored.receivedAt,
          })
          .returning({
            id: gameVersions.id,
            version: gameVersions.version,
            submittedAt: gameVersions.submittedAt,
          });
        if (!row) throw new Error('Sürüm kaydı dönmedi');
        await this.audit.record(tx, actor, {
          action: 'game.version_submitted',
          entityType: 'game_version',
          entityId: row.id,
          eventId,
          details: { gameId: game.id, version, kind: 'html5', fileId: stored.id },
        });
        return row;
      },
    );
    if (!attached) throw new Error('Sürüm kaydı dönmedi');
    return { ...attached, status: 'processing' as const };
  }

  /**
   * Jüriye ve sonuçlara girecek sürümü kesinleştirir. Bir oyunun tek kesin sürümü olur; yenisi seçilince eskisi
   * bırakılır (veritabanı da bunu tek kayıtla sınırlar). Taranması süren sürüm de seçilebilir: tarama zararlı
   * bulursa sürüm geçersiz olur ve kesinleştirme kalkar.
   */
  async finalize(actor: Actor, eventId: string, versionId: string) {
    return this.db.transaction(async (tx) => {
      const scope = await this.enter(tx, actor, eventId);
      const game = this.requireGame(scope);
      this.assertBeforeDeadline(scope, scope.now);
      const [version] = await tx
        .select()
        .from(gameVersions)
        .where(and(eq(gameVersions.id, versionId), eq(gameVersions.gameId, game.id)))
        .for('update');
      if (!version) throw notFound('Sürüm');
      if (version.status === 'invalid') throw invalidState('Geçersiz sürüm kesinleştirilemez.');
      if (!version.isFinal) {
        await tx
          .update(gameVersions)
          .set({ isFinal: false })
          .where(and(eq(gameVersions.gameId, game.id), eq(gameVersions.isFinal, true)));
        await tx.update(gameVersions).set({ isFinal: true }).where(eq(gameVersions.id, version.id));
        await this.audit.record(tx, actor, {
          action: 'game.version_finalized',
          entityType: 'game_version',
          entityId: version.id,
          eventId,
          details: { gameId: game.id, version: version.version },
        });
      }
      return { id: version.id, version: version.version };
    });
  }

  // ---------------------------------------------------------------- organizatör: yayın onayı

  /**
   * Yayın organizatörün onayıyla olur: hangi sürümün yayımlanacağını organizatör seçer. Yayındaki sürüm
   * açıkça işaretlidir (is_published); herkese açık sayfa ve oyun yolu yalnızca bu sürümü gösterir.
   */
  async publish(actor: Actor, eventId: string, gameId: string, versionId: string) {
    return this.db.transaction(async (tx) => {
      const event = await lockEventForWrite(tx, eventId);
      if (event.status !== 'published') {
        throw invalidState('Yalnızca yayındaki etkinliğin oyunları herkese açılır.');
      }
      const [game] = await tx
        .select()
        .from(games)
        .where(and(eq(games.id, gameId), eq(games.eventId, eventId)))
        .for('no key update');
      if (!game) throw notFound('Oyun');
      const [version] = await tx
        .select()
        .from(gameVersions)
        .where(and(eq(gameVersions.id, versionId), eq(gameVersions.gameId, game.id)))
        .for('update');
      if (!version) throw notFound('Sürüm');
      if (version.status !== 'ready') {
        throw invalidState(
          'Yalnızca hazır bir sürüm yayımlanabilir; işlenen ya da geçersiz sürüm yayımlanmaz.',
        );
      }
      await tx
        .update(gameVersions)
        .set({ isPublished: false })
        .where(and(eq(gameVersions.gameId, game.id), eq(gameVersions.isPublished, true)));
      await tx.update(gameVersions).set({ isPublished: true }).where(eq(gameVersions.id, version.id));
      await tx
        .update(games)
        .set({ status: 'published', publishedBy: actor.userId, publishedAt: sql`clock_timestamp()` })
        .where(eq(games.id, game.id));
      await this.audit.record(tx, actor, {
        action: 'game.published',
        entityType: 'game',
        entityId: game.id,
        eventId,
        details: { versionId: version.id, version: version.version },
      });
      return { gameId: game.id, versionId: version.id, version: version.version };
    });
  }

  async unpublish(actor: Actor, eventId: string, gameId: string) {
    return this.db.transaction(async (tx) => {
      await lockEventForWrite(tx, eventId);
      const [game] = await tx
        .select()
        .from(games)
        .where(and(eq(games.id, gameId), eq(games.eventId, eventId)))
        .for('no key update');
      if (!game) throw notFound('Oyun');
      if (game.status !== 'published') throw invalidState('Oyun zaten yayında değil.');
      await tx
        .update(gameVersions)
        .set({ isPublished: false })
        .where(and(eq(gameVersions.gameId, game.id), eq(gameVersions.isPublished, true)));
      await tx.update(games).set({ status: 'unpublished' }).where(eq(games.id, game.id));
      await this.audit.record(tx, actor, {
        action: 'game.unpublished',
        entityType: 'game',
        entityId: game.id,
        eventId,
      });
      return { gameId: game.id };
    });
  }
}
