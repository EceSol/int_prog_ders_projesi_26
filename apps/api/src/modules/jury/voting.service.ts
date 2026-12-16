import type { CastVoteInput } from '@gamejam/shared';
import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, inArray } from 'drizzle-orm';
import type { Actor } from '../../common/access/access.js';
import { AppError, conflict, invalidState, notFound } from '../../common/errors/app-error.js';
import { databaseNow } from '../../common/time.js';
import { DB, type Db, type Tx } from '../../db/client.js';
import { awardCategories, events, games, publicVotes, teams } from '../../db/schema/index.js';
import { lockEventForWrite } from '../events/event-lock.js';
import {
  hasTeamTie,
  readVotingWindow,
  readResultsClock,
  teamTieKeys,
  tieKey,
  VOTING_STATE_MESSAGES,
} from './jury.helpers.js';

/**
 * Halk oylaması. Oy kimliği giriş yapmış hesaptır (anonim oy yok); hesaplar yalnızca davetle ya da kabulle
 * açıldığı için kimse kendine yeni hesap açıp oy çoğaltamaz. Kategori başına tek oy, veritabanındaki
 * UNIQUE (kategori, seçmen) kısıtıyla garanti edilir; sonuç ayrı bir sayaçtan değil, satırların sayısından
 * hesaplanır (awards.service.ts). Verilen oy değiştirilmez ve geri alınmaz.
 */
@Injectable()
export class VotingService {
  constructor(@Inject(DB) private readonly db: Db) {}

  /** Oylama sayfasının verisi: pencere, kategoriler, oy verilebilecek (yayındaki) oyunlar ve kişinin kendi oyları. */
  async view(actor: Actor, slug: string) {
    return this.db.transaction(
      async (tx) => {
        const event = await this.findEvent(tx, slug);
        const window = await readVotingWindow(tx, event.id);
        const categories = await tx
          .select({
            id: awardCategories.id,
            name: awardCategories.name,
            description: awardCategories.description,
          })
          .from(awardCategories)
          .where(and(eq(awardCategories.eventId, event.id), eq(awardCategories.kind, 'public')))
          .orderBy(asc(awardCategories.position), asc(awardCategories.name));
        const published = await tx
          .select({
            id: games.id,
            slug: games.slug,
            title: games.title,
            description: games.description,
            genre: games.genre,
            teamId: games.teamId,
            teamName: teams.name,
          })
          .from(games)
          .innerJoin(teams, and(eq(teams.id, games.teamId), eq(teams.eventId, games.eventId)))
          .where(and(eq(games.eventId, event.id), eq(games.status, 'published')))
          .orderBy(asc(games.title), asc(games.id));
        const mine =
          categories.length === 0
            ? []
            : await tx
                .select({ categoryId: publicVotes.categoryId, gameId: publicVotes.gameId })
                .from(publicVotes)
                .where(
                  and(
                    eq(publicVotes.voterId, actor.userId),
                    inArray(
                      publicVotes.categoryId,
                      categories.map((category) => category.id),
                    ),
                  ),
                );
        const ties = await teamTieKeys(tx, event.id, [actor.userId]);
        return {
          event: { name: event.name, year: event.year, slug: event.slug },
          window: {
            startsAt: window.startsAt,
            endsAt: window.endsAt,
            state:
              event.status === 'archived' || (await readResultsClock(tx, event.id)).announced
                ? 'closed'
                : window.state,
          },
          now: await databaseNow(tx),
          categories: categories.map((category) => ({
            ...category,
            myVote: mine.find((vote) => vote.categoryId === category.id)?.gameId ?? null,
          })),
          games: published.map(({ teamId, ...game }) => ({
            ...game,
            own: ties.has(tieKey(teamId, actor.userId)),
          })),
        };
      },
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    );
  }

  /**
   * Oy verir. Etkinlik satırı kilitlendikten sonra pencere veritabanı saatiyle kontrol edilir: kapanış anında
   * gelen oy ya kapanıştan önce sayılır ya da hiç sayılmaz, arada kalmaz. Aynı kişinin eş zamanlı iki isteği
   * kilitte sıraya girer; ikincisi UNIQUE kısıtına çarpar ve reddedilir.
   */
  async cast(actor: Actor, slug: string, categoryId: string, input: CastVoteInput) {
    // Etkinlik kimliği adresteki kısa adından kilitsiz okunur; kilit sırası bunu gerektirir (önce etkinlik).
    const [ref] = await this.db.select({ id: events.id }).from(events).where(eq(events.slug, slug));
    if (!ref) throw notFound('Etkinlik');

    return this.db.transaction(async (tx) => {
      const event = await lockEventForWrite(tx, ref.id);
      if (event.status !== 'published') throw invalidState('Etkinlik yayında değil; oylama yapılamaz.');
      const [category] = await tx
        .select({ id: awardCategories.id })
        .from(awardCategories)
        .where(
          and(
            eq(awardCategories.id, categoryId),
            eq(awardCategories.eventId, event.id),
            eq(awardCategories.kind, 'public'),
          ),
        );
      if (!category) throw notFound('Oylama kategorisi');

      const window = await readVotingWindow(tx, event.id);
      if (window.state !== 'open') {
        const message = VOTING_STATE_MESSAGES[window.state];
        throw window.state === 'closed' ? new AppError('DEADLINE_PASSED', message) : invalidState(message);
      }
      const gameId = input.gameId.toLowerCase();
      const [game] = await tx
        .select({ id: games.id, teamId: games.teamId })
        .from(games)
        .where(and(eq(games.id, gameId), eq(games.eventId, event.id), eq(games.status, 'published')));
      if (!game) throw notFound('Oyun');
      if (await hasTeamTie(tx, event.id, game.teamId, actor.userId)) {
        throw invalidState('Kendi takımının oyununa oy veremezsin.');
      }
      if ((await readResultsClock(tx, event.id)).announced)
        throw invalidState('Sonuçlar açıklandı. Oylama sona erdi.');
      return this.insertVote(tx, event.id, category.id, game.id, actor.userId);
    });
  }

  private async insertVote(tx: Tx, eventId: string, categoryId: string, gameId: string, voterId: string) {
    const inserted = await tx
      .insert(publicVotes)
      .values({ eventId, categoryId, gameId, voterId })
      .onConflictDoNothing({ target: [publicVotes.categoryId, publicVotes.voterId] })
      .returning({ id: publicVotes.id });
    if (inserted.length === 0) throw conflict('Bu kategoride zaten oy kullandın. Verilen oy değiştirilemez.');
    return { categoryId, gameId };
  }

  private async findEvent(tx: Tx, slug: string) {
    const [event] = await tx
      .select({
        id: events.id,
        name: events.name,
        year: events.year,
        slug: events.slug,
        status: events.status,
      })
      .from(events)
      .where(and(eq(events.slug, slug), inArray(events.status, ['published', 'archived'])));
    if (!event) throw notFound('Etkinlik');
    return event;
  }
}
