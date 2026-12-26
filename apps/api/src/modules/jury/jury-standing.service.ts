import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { DB, type Db, type DbOrTx } from '../../db/client.js';
import { gameVersions, juryEvaluations, juryScores, users } from '../../db/schema/index.js';
import { rankGames } from './jury-ranking.js';
import {
  type FinalGame,
  findActiveJurySet,
  loadCriteria,
  loadFinalGames,
  readResultsClock,
} from './jury.helpers.js';

export interface StandingGame extends FinalGame {
  rank: number | null;
  tied: boolean;
  score: number | null;
  criterionAverages: Record<string, number>;
  /** Etkin ölçüt sürümüyle, oyunun kesin sürümüne atanmış değerlendirme sayısı. */
  assigned: number;
  /** Bunlardan gönderilmiş olanlar; yalnızca bunlar puana girer. */
  submitted: number;
  /** Puanını henüz göndermemiş jüri üyelerinin adları. */
  waitingOn: string[];
}

export interface Standing {
  set: { id: string; version: number; lockedAt: Date | null } | null;
  criteria: {
    id: string;
    name: string;
    description: string;
    minScore: number;
    maxScore: number;
    weight: number;
    position: number;
  }[];
  /** Sıralı: önce sırası olanlar (sıra, sonra eşitlikte başlığa göre), en sonda puanı olmayanlar. */
  games: StandingGame[];
  /** Atanmış ama gönderilmemiş değerlendirme sayısı (bütün oyunlarda). */
  missing: number;
}

/**
 * Jüri sıralaması: etkin ölçüt sürümü + oyunun kesin sürümü. Yalnızca bu ikisine bağlı, gönderilmiş
 * değerlendirmeler puana girer; eski ölçüt sürümüyle ya da eski oyun sürümüyle verilmiş puanlar saklanır
 * ama sıralamaya girmez. Sıralama her seferinde saklı puanlardan hesaplanır, ayrı bir sayaç tutulmaz.
 */
@Injectable()
export class JuryStandingService {
  constructor(@Inject(DB) private readonly db: Db) {}

  /** Organizatörün sıralama ekranı: sıralama ve sonuçların açıklanma durumu, tek anlık görüntüde. */
  async ranking(eventId: string) {
    return this.db.transaction(
      async (tx) => {
        const standing = await this.compute(tx, eventId);
        const results = await readResultsClock(tx, eventId);
        return { ...standing, results };
      },
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    );
  }

  async compute(db: DbOrTx, eventId: string): Promise<Standing> {
    const set = await findActiveJurySet(db, eventId);
    const finals = await loadFinalGames(db, eventId);
    if (!set) {
      return {
        set: null,
        criteria: [],
        games: finals.map((game) => ({
          ...game,
          rank: null,
          tied: false,
          score: null,
          criterionAverages: {},
          assigned: 0,
          submitted: 0,
          waitingOn: [],
        })),
        missing: 0,
      };
    }
    const criteria = await loadCriteria(db, eventId, set.id);
    const versionIds = finals.map((game) => game.versionId);
    const evaluations =
      versionIds.length === 0
        ? []
        : await db
            .select({
              id: juryEvaluations.id,
              gameVersionId: juryEvaluations.gameVersionId,
              jurorName: users.name,
              status: juryEvaluations.status,
            })
            .from(juryEvaluations)
            .innerJoin(users, eq(users.id, juryEvaluations.jurorId))
            .innerJoin(
              gameVersions,
              and(
                eq(gameVersions.id, juryEvaluations.gameVersionId),
                eq(gameVersions.eventId, juryEvaluations.eventId),
              ),
            )
            .where(
              and(
                eq(juryEvaluations.eventId, eventId),
                eq(juryEvaluations.criteriaSetId, set.id),
                inArray(juryEvaluations.gameVersionId, versionIds),
              ),
            )
            .orderBy(asc(users.name), asc(juryEvaluations.id));
    const submittedIds = evaluations.filter((row) => row.status === 'submitted').map((row) => row.id);
    const scoreRows =
      submittedIds.length === 0
        ? []
        : await db
            .select({
              evaluationId: juryScores.evaluationId,
              criterionId: juryScores.criterionId,
              score: juryScores.score,
            })
            .from(juryScores)
            .where(inArray(juryScores.evaluationId, submittedIds));
    const scoresOf = new Map<string, Record<string, number>>();
    for (const row of scoreRows) {
      const own = scoresOf.get(row.evaluationId) ?? {};
      own[row.criterionId] = row.score;
      scoresOf.set(row.evaluationId, own);
    }

    const gameOfVersion = new Map(finals.map((game) => [game.versionId, game.gameId]));
    const ranked = rankGames(
      criteria,
      finals.map((game) => game.gameId),
      evaluations.flatMap((row) => {
        const gameId = gameOfVersion.get(row.gameVersionId);
        const scores = scoresOf.get(row.id);
        return row.status === 'submitted' && gameId && scores ? [{ gameId, scores }] : [];
      }),
    );
    const byGame = new Map(finals.map((game) => [game.gameId, game]));

    const games = ranked.map((entry): StandingGame => {
      const game = byGame.get(entry.gameId)!;
      const own = evaluations.filter((row) => row.gameVersionId === game.versionId);
      return {
        ...game,
        rank: entry.rank,
        tied: entry.tied,
        score: entry.score,
        criterionAverages: entry.criterionAverages,
        assigned: own.length,
        submitted: own.filter((row) => row.status === 'submitted').length,
        waitingOn: own.filter((row) => row.status !== 'submitted').map((row) => row.jurorName),
      };
    });
    // Sırası olanlar sıralı geldi; eşit sıradakiler ve sırasızlar başlığa göre dizilir (ekranda sabit görünüm).
    const withRank = games.filter((game) => game.rank !== null);
    const withoutRank = games.filter((game) => game.rank === null);
    const stable = (a: StandingGame, b: StandingGame) => a.title.localeCompare(b.title, 'tr');
    return {
      set: { id: set.id, version: set.version, lockedAt: set.lockedAt },
      criteria,
      games: [
        ...withRank.sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0) || stable(a, b)),
        ...withoutRank.sort(stable),
      ],
      missing: games.reduce((sum, game) => sum + (game.assigned - game.submitted), 0),
    };
  }
}
