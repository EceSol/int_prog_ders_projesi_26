import { MAX_GAME_SCREENSHOTS, MAX_GAME_VERSIONS } from '@gamejam/shared';
import { Inject, Injectable } from '@nestjs/common';
import { and, asc, desc, eq, isNull } from 'drizzle-orm';
import type { Actor } from '../../common/access/access.js';
import { notFound } from '../../common/errors/app-error.js';
import { databaseNow } from '../../common/time.js';
import { DB, type Db, type DbOrTx } from '../../db/client.js';
import {
  eventSettings,
  files,
  gameScreenshots,
  gameVersions,
  games,
  participants,
  teamMembers,
  teams,
  users,
} from '../../db/schema/index.js';
import { FILE_RULES, gameBuildLimit } from '../files/file-rules.js';
import { effectiveDeadline, findActiveTeam, jamPhase, loadJam } from './jam-rules.js';

type Game = typeof games.$inferSelect;

/** Takım ve organizatörün oyun kaydı. Jüriye atanan sürüm ve herkese açık görünüm ayrı okunur. */
export async function gameView(db: DbOrTx, game: Game) {
  const [screenshots, versions, members] = await Promise.all([
    db
      .select({ fileId: gameScreenshots.fileId, position: gameScreenshots.position, status: files.status })
      .from(gameScreenshots)
      .innerJoin(files, eq(files.id, gameScreenshots.fileId))
      .where(eq(gameScreenshots.gameId, game.id))
      .orderBy(asc(gameScreenshots.position)),
    db
      .select({
        id: gameVersions.id,
        version: gameVersions.version,
        status: gameVersions.status,
        statusDetail: gameVersions.statusDetail,
        kind: gameVersions.buildFileId,
        downloadUrl: gameVersions.downloadUrl,
        isPlayableInBrowser: gameVersions.isPlayableInBrowser,
        notes: gameVersions.notes,
        isFinal: gameVersions.isFinal,
        isPublished: gameVersions.isPublished,
        submittedAt: gameVersions.submittedAt,
        submittedByName: users.name,
      })
      .from(gameVersions)
      .innerJoin(users, eq(users.id, gameVersions.submittedBy))
      .where(eq(gameVersions.gameId, game.id))
      .orderBy(desc(gameVersions.version)),
    db
      .select({ name: users.name, category: teamMembers.category, duty: teamMembers.duty })
      .from(teamMembers)
      .innerJoin(participants, eq(participants.id, teamMembers.participantId))
      .innerJoin(users, eq(users.id, participants.userId))
      .where(and(eq(teamMembers.teamId, game.teamId), isNull(teamMembers.leftAt)))
      .orderBy(asc(users.name)),
  ]);
  return {
    id: game.id,
    slug: game.slug,
    title: game.title,
    description: game.description,
    genre: game.genre,
    engine: game.engine,
    technologies: game.technologies,
    videoUrl: game.videoUrl,
    sourceUrl: game.sourceUrl,
    instructions: game.instructions,
    status: game.status,
    publishedAt: game.publishedAt,
    screenshots,
    versions: versions.map(({ kind, ...version }) => ({
      ...version,
      kind: kind ? ('html5' as const) : ('link' as const),
    })),
    members,
  };
}

@Injectable()
export class GamesReadService {
  constructor(@Inject(DB) private readonly db: Db) {}

  /** Katılımcının kendi takımının oyunu. Takımı yoksa takım ve oyun boş döner (sayfa bunu açıkça söyler). */
  async teamGame(actor: Actor, eventId: string) {
    const now = await databaseNow(this.db);
    const jam = await loadJam(this.db, eventId);
    const member = await findActiveTeam(this.db, actor.userId, eventId);
    const timing = member && jam ? await effectiveDeadline(this.db, eventId, member.teamId, jam) : null;
    const [game] = member
      ? await this.db.select().from(games).where(eq(games.teamId, member.teamId))
      : [undefined];
    const [settings] = await this.db
      .select({ build: eventSettings.maxGameBuildBytes })
      .from(eventSettings)
      .where(eq(eventSettings.eventId, eventId));
    const phase = jamPhase(jam, timing?.deadline, now);
    return {
      now,
      phase,
      schedule: jam ? { startsAt: jam.startsAt, submissionDeadline: jam.submissionDeadline } : null,
      team: member
        ? {
            id: member.teamId,
            name: member.name,
            number: member.number,
            deadline: timing?.deadline ?? null,
            extended: timing?.extended ?? false,
          }
        : null,
      game: game ? await gameView(this.db, game) : null,
      limits: {
        maxScreenshots: MAX_GAME_SCREENSHOTS,
        maxVersions: MAX_GAME_VERSIONS,
        maxBuildBytes: gameBuildLimit(settings?.build ?? FILE_RULES.game_build.maxBytes),
      },
      // Yalnızca ekranın kullanışlı olması için ipucu; asıl denetim yazma uçlarında, kilit altında yapılır.
      can: {
        edit: Boolean(timing && now <= timing.deadline),
        submit: phase === 'open',
      },
    };
  }

  /** Organizatörün oyun ayrıntısı: kayıt, bütün sürümler ve takım. */
  async organizerGame(eventId: string, gameId: string) {
    const [game] = await this.db
      .select()
      .from(games)
      .where(and(eq(games.id, gameId), eq(games.eventId, eventId)));
    if (!game) throw notFound('Oyun');
    const [team] = await this.db.select().from(teams).where(eq(teams.id, game.teamId));
    const now = await databaseNow(this.db);
    const jam = await loadJam(this.db, eventId);
    const timing = jam ? await effectiveDeadline(this.db, eventId, game.teamId, jam) : null;
    return {
      now,
      team: team ? { id: team.id, name: team.name, number: team.number } : null,
      deadline: timing?.deadline ?? null,
      game: await gameView(this.db, game),
    };
  }
}
