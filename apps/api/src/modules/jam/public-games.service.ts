import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import { notFound } from '../../common/errors/app-error.js';
import { DB, type Db } from '../../db/client.js';
import {
  events,
  files,
  gameScreenshots,
  gameVersions,
  games,
  participants,
  teamMembers,
  teams,
  users,
} from '../../db/schema/index.js';

/** "Ece Sol" → "Ec*** So***": herkese açık sayfada kişi adları maskelenir (yönerge §18: kişisel veri yayımlanmaz). */
export function maskName(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => `${[...word].slice(0, word.length > 2 ? 2 : 1).join('')}***`)
    .join(' ');
}

/**
 * Herkese açık oyun sayfaları. Yalnızca organizatörün yayımladığı oyunların yayımlanan sürümü görünür; taslak,
 * yayından kaldırılmış ve taranması bitmemiş her şey yoktur (404). Etkinlik de yayında ya da arşivde olmalı.
 */
@Injectable()
export class PublicGamesService {
  constructor(@Inject(DB) private readonly db: Db) {}

  private async findEvent(slug: string) {
    const [event] = await this.db
      .select({ id: events.id, slug: events.slug, name: events.name, year: events.year })
      .from(events)
      .where(and(eq(events.slug, slug), inArray(events.status, ['published', 'archived'])));
    if (!event) throw notFound('Etkinlik');
    return event;
  }

  async list(slug: string) {
    const event = await this.findEvent(slug);
    const rows = await this.db
      .select({
        id: games.id,
        slug: games.slug,
        title: games.title,
        genre: games.genre,
        engine: games.engine,
        teamName: teams.name,
        playable: gameVersions.isPlayableInBrowser,
      })
      .from(games)
      .innerJoin(teams, eq(teams.id, games.teamId))
      .innerJoin(gameVersions, and(eq(gameVersions.gameId, games.id), eq(gameVersions.isPublished, true)))
      .where(and(eq(games.eventId, event.id), eq(games.status, 'published')))
      .orderBy(asc(games.title));
    const covers = rows.length
      ? await this.db
          .select({ gameId: gameScreenshots.gameId, fileId: gameScreenshots.fileId })
          .from(gameScreenshots)
          .innerJoin(files, and(eq(files.id, gameScreenshots.fileId), eq(files.status, 'clean')))
          .where(
            inArray(
              gameScreenshots.gameId,
              rows.map((row) => row.id),
            ),
          )
          .orderBy(asc(gameScreenshots.position))
      : [];
    return {
      event: { slug: event.slug, name: event.name, year: event.year },
      games: rows.map(({ id, ...row }) => ({
        ...row,
        coverFileId: covers.find((cover) => cover.gameId === id)?.fileId ?? null,
      })),
    };
  }

  async get(slug: string, gameSlug: string) {
    const event = await this.findEvent(slug);
    const [row] = await this.db
      .select({ game: games, team: teams, version: gameVersions })
      .from(games)
      .innerJoin(teams, eq(teams.id, games.teamId))
      .innerJoin(gameVersions, and(eq(gameVersions.gameId, games.id), eq(gameVersions.isPublished, true)))
      .where(and(eq(games.eventId, event.id), eq(games.slug, gameSlug), eq(games.status, 'published')));
    if (!row || row.version.status !== 'ready') throw notFound('Oyun');
    const [screenshots, members] = await Promise.all([
      this.db
        .select({ fileId: gameScreenshots.fileId })
        .from(gameScreenshots)
        .innerJoin(files, and(eq(files.id, gameScreenshots.fileId), eq(files.status, 'clean')))
        .where(eq(gameScreenshots.gameId, row.game.id))
        .orderBy(asc(gameScreenshots.position)),
      this.db
        .select({ name: users.name, category: teamMembers.category, duty: teamMembers.duty })
        .from(teamMembers)
        .innerJoin(participants, eq(participants.id, teamMembers.participantId))
        .innerJoin(users, eq(users.id, participants.userId))
        .where(and(eq(teamMembers.teamId, row.team.id), isNull(teamMembers.leftAt)))
        .orderBy(asc(users.name)),
    ]);
    const { game, version } = row;
    return {
      event: { slug: event.slug, name: event.name, year: event.year },
      team: { name: row.team.name, number: row.team.number },
      game: {
        slug: game.slug,
        title: game.title,
        description: game.description,
        genre: game.genre,
        engine: game.engine,
        technologies: game.technologies,
        videoUrl: game.videoUrl,
        sourceUrl: game.sourceUrl,
        instructions: game.instructions,
        publishedAt: game.publishedAt,
      },
      version: {
        id: version.id,
        version: version.version,
        submittedAt: version.submittedAt,
        downloadUrl: version.downloadUrl,
        // Tarayıcıda oynanacaksa iframe'in adresi: oyun ayrı yoldan, CSP sandbox başlığıyla sunulur.
        playUrl: version.isPlayableInBrowser ? `/oyunlar/${version.id}/index.html` : null,
      },
      screenshots,
      members: members.map((member) => ({ ...member, name: maskName(member.name) })),
    };
  }
}
