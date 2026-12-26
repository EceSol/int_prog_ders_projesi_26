import type {
  AnnounceAwardsInput,
  AwardCategoryCreateInput,
  AwardCategoryUpdateInput,
  DetermineAwardsInput,
} from '@gamejam/shared';
import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, type SQL, sql } from 'drizzle-orm';
import type { Actor, EventContext } from '../../common/access/access.js';
import { AuditService } from '../../common/audit/audit.service.js';
import { AppError, conflict, invalidState, notFound } from '../../common/errors/app-error.js';
import { databaseNow } from '../../common/time.js';
import { DB, type Db, type DbOrTx, type Tx } from '../../db/client.js';
import {
  awardCategories,
  awards,
  eventSettings,
  events,
  games,
  publicVotes,
  teams,
} from '../../db/schema/index.js';
import { lockEventForWrite } from '../events/event-lock.js';
import { followsStanding, rankByVotes } from './jury-ranking.js';
import { JuryStandingService } from './jury-standing.service.js';
import { readResultsClock, readVotingWindow } from './jury.helpers.js';

export interface Candidate {
  gameId: string;
  title: string;
  teamName: string;
  rank: number | null;
  tied: boolean;
  /** Jüri kategorisinde 0–100 jüri puanı. */
  score?: number | null;
  /** Jüri kategorisinde gönderilmiş / atanmış değerlendirme. */
  submitted?: number;
  assigned?: number;
  /** Halk kategorisinde oy sayısı (COUNT). */
  votes?: number;
}

interface Standings {
  candidates: Candidate[];
  /** Jüri kategorisinde atanmış ama gönderilmemiş değerlendirme sayısı. */
  missing: number;
}

@Injectable()
export class AwardsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly audit: AuditService,
    private readonly standing: JuryStandingService,
  ) {}

  // ----------------------------------------------------------------- organizatör ekranı

  /** Kategoriler, adaylarıyla sıralamaları ve (varsa) belirlenmiş kazananlarıyla; açıklama ve oylama durumu. */
  async overview(event: EventContext) {
    return this.db.transaction(
      async (tx) => {
        const categories = await tx
          .select()
          .from(awardCategories)
          .where(eq(awardCategories.eventId, event.id))
          .orderBy(asc(awardCategories.position), asc(awardCategories.name));
        const winners = await tx
          .select({
            categoryId: awards.categoryId,
            rank: awards.rank,
            gameId: awards.gameId,
            note: awards.note,
            title: games.title,
            teamName: teams.name,
          })
          .from(awards)
          .innerJoin(games, and(eq(games.id, awards.gameId), eq(games.eventId, awards.eventId)))
          .innerJoin(teams, and(eq(teams.id, games.teamId), eq(teams.eventId, games.eventId)))
          .where(eq(awards.eventId, event.id))
          .orderBy(asc(awards.rank));
        const results = await readResultsClock(tx, event.id);
        const voting = await readVotingWindow(tx, event.id);
        const juryStanding = await this.juryStandings(tx, event.id);

        const items = [];
        for (const category of categories) {
          const standings =
            category.kind === 'jury' ? juryStanding : await this.publicStandings(tx, event.id, category.id);
          const own = winners.filter((winner) => winner.categoryId === category.id);
          items.push({
            id: category.id,
            name: category.name,
            description: category.description,
            kind: category.kind,
            position: category.position,
            candidates: standings.candidates,
            missing: standings.missing,
            winners: own.map(({ rank, gameId, title, teamName, note }) => ({
              rank,
              gameId,
              title,
              teamName,
              note,
            })),
            locked: results.announced,
          });
        }
        return {
          results: { announcesAt: results.announcesAt, announced: results.announced },
          voting: { startsAt: voting.startsAt, endsAt: voting.endsAt, state: voting.state },
          categories: items,
          now: await databaseNow(tx),
        };
      },
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    );
  }

  async createCategory(actor: Actor, event: EventContext, input: AwardCategoryCreateInput) {
    return this.db.transaction(async (tx) => {
      await lockEventForWrite(tx, event.id);
      if ((await readResultsClock(tx, event.id)).announced)
        throw invalidState('Sonuçlar açıklandı. Kategori eklenemez.');
      const [duplicate] = await tx
        .select({ id: awardCategories.id })
        .from(awardCategories)
        .where(and(eq(awardCategories.eventId, event.id), eq(awardCategories.name, input.name)));
      if (duplicate) throw conflict('Bu adla bir kategori zaten var.');
      const [created] = await tx
        .insert(awardCategories)
        .values({ eventId: event.id, ...input })
        .returning({ id: awardCategories.id });
      if (!created) throw new Error('Kategori kaydı dönmedi');
      await this.audit.record(tx, actor, {
        action: 'award_category.created',
        entityType: 'award_category',
        entityId: created.id,
        eventId: event.id,
        details: { name: input.name, kind: input.kind },
      });
      return created;
    });
  }

  async updateCategory(
    actor: Actor,
    event: EventContext,
    categoryId: string,
    input: AwardCategoryUpdateInput,
  ) {
    await this.db.transaction(async (tx) => {
      await lockEventForWrite(tx, event.id);
      const category = await this.lockCategory(tx, event.id, categoryId);
      if (input.name !== undefined && input.name !== category.name) {
        const [duplicate] = await tx
          .select({ id: awardCategories.id })
          .from(awardCategories)
          .where(and(eq(awardCategories.eventId, event.id), eq(awardCategories.name, input.name)));
        if (duplicate) throw conflict('Bu adla bir kategori zaten var.');
      }
      await tx.update(awardCategories).set(input).where(eq(awardCategories.id, category.id));
      await this.audit.record(tx, actor, {
        action: 'award_category.updated',
        entityType: 'award_category',
        entityId: category.id,
        eventId: event.id,
        details: { fields: Object.keys(input) },
      });
    });
  }

  /** Kazananı ya da oyu olan kategori silinmez: geçmiş kayıt korunur. */
  async deleteCategory(actor: Actor, event: EventContext, categoryId: string) {
    await this.db.transaction(async (tx) => {
      await lockEventForWrite(tx, event.id);
      const category = await this.lockCategory(tx, event.id, categoryId);
      const [winner] = await tx
        .select({ id: awards.id })
        .from(awards)
        .where(eq(awards.categoryId, category.id))
        .limit(1);
      const [vote] = await tx
        .select({ id: publicVotes.id })
        .from(publicVotes)
        .where(eq(publicVotes.categoryId, category.id))
        .limit(1);
      if (winner || vote) {
        throw invalidState('Kazananı ya da oyu olan kategori silinemez. Önce kazananları temizle.');
      }
      await tx.delete(awardCategories).where(eq(awardCategories.id, category.id));
      await this.audit.record(tx, actor, {
        action: 'award_category.deleted',
        entityType: 'award_category',
        entityId: category.id,
        eventId: event.id,
        details: { name: category.name, kind: category.kind },
      });
    });
  }

  // ----------------------------------------------------------------- kazananları belirleme

  /**
   * Kategorinin kazananlarını yazar (öncekilerin yerine). Kazananlar hesaplanan sıralamaya uymalıdır; uymuyorsa
   * ya da jüri değerlendirmeleri eksikse gerekçe zorunludur ve denetim kaydına yazılır. Sonuçlar açıklandıktan
   * sonra kategoriler değişmez. Halk kategorisinde oylama bitmeden kazanan belirlenmez.
   */
  async determine(actor: Actor, event: EventContext, categoryId: string, input: DetermineAwardsInput) {
    return this.db.transaction(async (tx) => {
      await lockEventForWrite(tx, event.id);
      const category = await this.lockCategory(tx, event.id, categoryId);

      const picks = input.winners.map((winner) => winner.gameId.toLowerCase());
      let needsReason: string | null = null;
      if (picks.length > 0) {
        if (category.kind === 'public') {
          const voting = await readVotingWindow(tx, event.id);
          if (voting.state !== 'closed') {
            throw invalidState('Halk oylaması bitmeden kazananlar belirlenemez.');
          }
        }
        const standings =
          category.kind === 'jury'
            ? await this.juryStandings(tx, event.id)
            : await this.publicStandings(tx, event.id, category.id);
        const byId = new Map(standings.candidates.map((candidate) => [candidate.gameId, candidate]));
        const fields: Record<string, string[]> = {};
        picks.forEach((gameId, index) => {
          if (!byId.has(gameId)) fields[`winners.${index}.gameId`] = ['Bu oyun bu kategoriye aday değil'];
        });
        if (Object.keys(fields).length > 0) {
          throw new AppError(
            'VALIDATION_FAILED',
            'Seçilen oyunlardan biri bu kategoride aday değil.',
            fields,
          );
        }
        const rankOf = new Map(standings.candidates.map((candidate) => [candidate.gameId, candidate.rank]));
        if (!followsStanding(picks, rankOf)) {
          needsReason = 'Seçtiğin kazananlar hesaplanan sıralamadan farklı: gerekçe yaz.';
        } else if (category.kind === 'jury' && standings.missing > 0) {
          needsReason = `${standings.missing} değerlendirme henüz gönderilmedi: eksik değerlendirmeyle belirlemek için gerekçe yaz.`;
        }
        if (needsReason && !input.reason) {
          throw new AppError('VALIDATION_FAILED', needsReason, { reason: [needsReason] });
        }
      }

      await tx.delete(awards).where(eq(awards.categoryId, category.id));
      if (input.winners.length > 0) {
        await tx.insert(awards).values(
          input.winners.map((winner, index) => ({
            eventId: event.id,
            categoryId: category.id,
            gameId: winner.gameId.toLowerCase(),
            rank: index + 1,
            note: winner.note,
            createdBy: actor.userId,
          })),
        );
      }
      await this.audit.record(tx, actor, {
        action: input.winners.length > 0 ? 'award.determined' : 'award.cleared',
        entityType: 'award_category',
        entityId: category.id,
        eventId: event.id,
        reason: needsReason ? input.reason : undefined,
        details: { winners: picks, deviation: needsReason !== null },
      });
    });
  }

  // ----------------------------------------------------------------- açıklama

  /**
   * Sonuçların açıklanma zamanı: hemen, planlı ya da planı iptal. Zaman, etkinlik ayarlarındaki jüri sonuç
   * zamanıdır; sayfalar her okumada veritabanı saatiyle karşılaştırır, açıklama için ayrıca iş çalışmaz.
   * Açıklanan sonuç geri alınmaz.
   */
  async announce(actor: Actor, event: EventContext, input: AnnounceAwardsInput) {
    return this.db.transaction(async (tx) => {
      const locked = await lockEventForWrite(tx, event.id);
      const results = await readResultsClock(tx, event.id);
      if (results.announced) throw invalidState('Sonuçlar zaten açıklandı; geri alınamaz.');

      if (input.mode === 'cancel') {
        if (results.announcesAt) await this.setAnnouncement(tx, event.id, sql`null`);
        await this.audit.record(tx, actor, {
          action: 'awards.announcement_cancelled',
          entityType: 'event',
          entityId: event.id,
          eventId: event.id,
          details: { previous: results.announcesAt },
        });
        return { announcesAt: null, announced: false };
      }

      if (locked.status !== 'published') {
        throw invalidState('Etkinlik yayında değil; sonuçlar açıklanamaz.');
      }
      const [{ total } = { total: 0 }] = await tx
        .select({ total: sql<number>`count(*)::int` })
        .from(awards)
        .where(eq(awards.eventId, event.id));
      if (total === 0) throw invalidState('Önce en az bir kategoride kazanan belirle.');

      if (input.mode === 'schedule') {
        if (!input.at)
          throw new AppError('VALIDATION_FAILED', 'Planlanan zamanı seç.', { at: ['Planlanan zamanı seç'] });
        const [check] = await tx
          .select({ future: sql<boolean>`${input.at.toISOString()}::timestamptz > clock_timestamp()` })
          .from(eventSettings)
          .where(eq(eventSettings.eventId, event.id));
        if (!check?.future) throw invalidState('Planlanan zaman gelecekte olmalı.');
        await this.setAnnouncement(tx, event.id, sql`${input.at.toISOString()}::timestamptz`);
        await this.audit.record(tx, actor, {
          action: 'awards.announcement_scheduled',
          entityType: 'event',
          entityId: event.id,
          eventId: event.id,
          details: { announcesAt: input.at, previous: results.announcesAt },
        });
        return { announcesAt: input.at, announced: false };
      }

      await this.setAnnouncement(tx, event.id, sql`clock_timestamp()`);
      await this.audit.record(tx, actor, {
        action: 'awards.announced',
        entityType: 'event',
        entityId: event.id,
        eventId: event.id,
        details: { previous: results.announcesAt },
      });
      const after = await readResultsClock(tx, event.id);
      return { announcesAt: after.announcesAt, announced: after.announced };
    });
  }

  // ----------------------------------------------------------------- herkese açık sonuçlar

  /**
   * Herkese açık sonuçlar. Açıklanma zamanı gelmediyse hiçbir kazanan, hatta kategori adı bile dönmez.
   * Cevapta kimlik ve oy sayısı yoktur: yalnızca ekranda gösterilecek bilgi.
   */
  async publicResults(slug: string) {
    return this.db.transaction(
      async (tx) => {
        const [event] = await tx
          .select({ id: events.id, name: events.name, year: events.year, status: events.status })
          .from(events)
          .where(and(eq(events.slug, slug), sql`${events.status} in ('published', 'archived')`));
        if (!event) throw notFound('Etkinlik');
        const results = await readResultsClock(tx, event.id);
        const now = await databaseNow(tx);
        const base = { event: { name: event.name, year: event.year }, announcesAt: results.announcesAt, now };
        if (!results.announced) return { ...base, announced: false as const, categories: [] };

        const rows = await tx
          .select({
            categoryId: awardCategories.id,
            categoryName: awardCategories.name,
            description: awardCategories.description,
            kind: awardCategories.kind,
            position: awardCategories.position,
            rank: awards.rank,
            note: awards.note,
            title: games.title,
            slug: games.slug,
            teamName: teams.name,
          })
          .from(awards)
          .innerJoin(
            awardCategories,
            and(eq(awardCategories.id, awards.categoryId), eq(awardCategories.eventId, awards.eventId)),
          )
          .innerJoin(games, and(eq(games.id, awards.gameId), eq(games.eventId, awards.eventId)))
          .innerJoin(teams, and(eq(teams.id, games.teamId), eq(teams.eventId, games.eventId)))
          .where(eq(awards.eventId, event.id))
          .orderBy(asc(awardCategories.position), asc(awardCategories.name), asc(awards.rank));

        const categories: {
          name: string;
          description: string;
          kind: 'jury' | 'public';
          winners: { rank: number; note: string; title: string; slug: string; teamName: string }[];
        }[] = [];
        const byId = new Map<string, (typeof categories)[number]>();
        for (const row of rows) {
          let category = byId.get(row.categoryId);
          if (!category) {
            category = { name: row.categoryName, description: row.description, kind: row.kind, winners: [] };
            byId.set(row.categoryId, category);
            categories.push(category);
          }
          category.winners.push({
            rank: row.rank,
            note: row.note,
            title: row.title,
            slug: row.slug,
            teamName: row.teamName,
          });
        }
        return { ...base, announced: true as const, categories };
      },
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    );
  }

  // ----------------------------------------------------------------- yardımcılar

  private setAnnouncement(tx: Tx, eventId: string, value: SQL) {
    return tx
      .update(eventSettings)
      .set({ juryResultsAt: value, updatedAt: sql`clock_timestamp()` })
      .where(eq(eventSettings.eventId, eventId));
  }

  private async lockCategory(tx: Tx, eventId: string, categoryId: string) {
    const [category] = await tx
      .select()
      .from(awardCategories)
      .where(and(eq(awardCategories.id, categoryId), eq(awardCategories.eventId, eventId)))
      .for('update');
    if (!category) throw notFound('Ödül kategorisi');
    if ((await readResultsClock(tx, eventId)).announced)
      throw invalidState('Sonuçlar açıklandı. Kategori değiştirilemez.');
    return category;
  }

  /** Jüri kategorisi: etkin ölçüt sürümü ve kesin oyun sürümüyle hesaplanan sıralama. */
  private async juryStandings(db: DbOrTx, eventId: string): Promise<Standings> {
    const standing = await this.standing.compute(db, eventId);
    return {
      missing: standing.missing,
      candidates: standing.games.map((game) => ({
        gameId: game.gameId,
        title: game.title,
        teamName: game.teamName,
        rank: game.rank,
        tied: game.tied,
        score: game.score,
        submitted: game.submitted,
        assigned: game.assigned,
      })),
    };
  }

  /** Halk kategorisi: yayındaki oyunlar ve oy sayıları (satırların COUNT'u; ayrı sayaç yok). */
  private async publicStandings(db: DbOrTx, eventId: string, categoryId: string): Promise<Standings> {
    const rows = await db
      .select({
        gameId: games.id,
        title: games.title,
        teamName: teams.name,
        votes: sql<number>`count(${publicVotes.id})::int`,
      })
      .from(games)
      .innerJoin(teams, and(eq(teams.id, games.teamId), eq(teams.eventId, games.eventId)))
      .leftJoin(publicVotes, and(eq(publicVotes.gameId, games.id), eq(publicVotes.categoryId, categoryId)))
      .where(and(eq(games.eventId, eventId), eq(games.status, 'published')))
      .groupBy(games.id, teams.name)
      .orderBy(asc(games.title));
    const ranked = rankByVotes(rows.map((row) => ({ gameId: row.gameId, votes: row.votes })));
    const byId = new Map(rows.map((row) => [row.gameId, row]));
    return {
      missing: 0,
      candidates: ranked.map((entry) => ({
        gameId: entry.gameId,
        title: byId.get(entry.gameId)!.title,
        teamName: byId.get(entry.gameId)!.teamName,
        rank: entry.rank,
        tied: entry.tied,
        votes: entry.votes,
      })),
    };
  }
}
