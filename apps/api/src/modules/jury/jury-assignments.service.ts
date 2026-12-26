import type { JuryAssignInput, JuryReopenInput } from '@gamejam/shared';
import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, sql } from 'drizzle-orm';
import type { Actor, EventContext } from '../../common/access/access.js';
import { AuditService } from '../../common/audit/audit.service.js';
import { conflict, invalidState, notFound } from '../../common/errors/app-error.js';
import { databaseNow } from '../../common/time.js';
import { DB, type Db } from '../../db/client.js';
import {
  awardCategories,
  awards,
  criteriaSets,
  gameVersions,
  games,
  juryEvaluations,
  users,
} from '../../db/schema/index.js';
import { lockEventForWrite } from '../events/event-lock.js';
import { lockEvaluation } from './jury-evaluation-lock.js';
import { JuryStandingService } from './jury-standing.service.js';
import {
  eligibleJurors,
  hasTeamTie,
  loadFinalGames,
  loadNotReadyGames,
  readResultsClock,
  requireActiveJurySet,
  teamTieKeys,
  tieKey,
} from './jury.helpers.js';

@Injectable()
export class JuryAssignmentsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly audit: AuditService,
    private readonly standing: JuryStandingService,
  ) {}

  /** Organizatörün genel bakışı: kimin hangi oyunu ne kadar puanladığı, eksikler, sonuçların durumu. */
  async overview(event: EventContext) {
    // Bütün okumalar tek anlık görüntüde: sayılar ve listeler birbiriyle çelişmez.
    return this.db.transaction(
      async (tx) => {
        const standing = await this.standing.compute(tx, event.id);
        const jurors = await eligibleJurors(tx, event.id);
        const notReady = await loadNotReadyGames(tx, event.id);
        const results = await readResultsClock(tx, event.id);
        const now = await databaseNow(tx);

        const evaluations = standing.set
          ? await tx
              .select({
                id: juryEvaluations.id,
                gameId: gameVersions.gameId,
                jurorId: juryEvaluations.jurorId,
                jurorName: users.name,
                status: juryEvaluations.status,
                submittedAt: juryEvaluations.submittedAt,
                hasFeedback: sql<boolean>`${juryEvaluations.status} = 'submitted' and ${juryEvaluations.feedback} <> ''`,
              })
              .from(juryEvaluations)
              .innerJoin(
                gameVersions,
                and(
                  eq(gameVersions.id, juryEvaluations.gameVersionId),
                  eq(gameVersions.eventId, juryEvaluations.eventId),
                  eq(gameVersions.isFinal, true),
                ),
              )
              .innerJoin(users, eq(users.id, juryEvaluations.jurorId))
              .where(
                and(
                  eq(juryEvaluations.eventId, event.id),
                  eq(juryEvaluations.criteriaSetId, standing.set.id),
                ),
              )
              .orderBy(asc(users.name), asc(juryEvaluations.id))
          : [];

        const [awarded] = await tx
          .select({ total: sql<number>`count(*)::int` })
          .from(awards)
          .where(eq(awards.eventId, event.id));

        const jurorStats = jurors.map((juror) => {
          const own = evaluations.filter((row) => row.jurorId === juror.id);
          return {
            id: juror.id,
            name: juror.name,
            assigned: own.length,
            submitted: own.filter((row) => row.status === 'submitted').length,
          };
        });
        const gameTitles = new Map(standing.games.map((game) => [game.gameId, game.title]));
        return {
          criteriaSet: standing.set,
          counts: {
            games: standing.games.length,
            jurors: jurors.length,
            assigned: evaluations.length,
            submitted: evaluations.filter((row) => row.status === 'submitted').length,
            notReady: notReady.length,
          },
          jurors: jurorStats,
          games: standing.games.map((game) => ({
            gameId: game.gameId,
            title: game.title,
            teamName: game.teamName,
            versionNumber: game.versionNumber,
            rank: game.rank,
            tied: game.tied,
            score: game.score,
            assigned: game.assigned,
            submitted: game.submitted,
            waitingOn: game.waitingOn,
          })),
          notReady,
          evaluations: evaluations.map((row) => ({
            id: row.id,
            gameId: row.gameId,
            gameTitle: gameTitles.get(row.gameId) ?? '',
            jurorId: row.jurorId,
            jurorName: row.jurorName,
            status: row.status,
            submittedAt: row.submittedAt,
            hasFeedback: row.hasFeedback,
          })),
          results: {
            announcesAt: results.announcesAt,
            announced: results.announced,
            hasAwards: (awarded?.total ?? 0) > 0,
          },
          now,
        };
      },
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    );
  }

  /** Bir jüri üyesini bir oyuna atar. Değerlendirme oyunun o anki kesin sürümüne ve etkin ölçüt sürümüne bağlanır. */
  async assign(actor: Actor, event: EventContext, input: JuryAssignInput) {
    return this.db.transaction(async (tx) => {
      await lockEventForWrite(tx, event.id);
      if ((await readResultsClock(tx, event.id)).announced)
        throw invalidState('Sonuçlar açıklandı. Yeni atama yapılamaz.');
      const set = await requireActiveJurySet(tx, event.id, 'share');
      const [game] = await tx
        .select({ id: games.id, teamId: games.teamId })
        .from(games)
        .where(and(eq(games.id, input.gameId), eq(games.eventId, event.id)))
        .for('share');
      if (!game) throw notFound('Oyun');
      const [final] = await loadFinalGames(tx, event.id, game.id);
      if (!final) throw invalidState('Bu oyunun jüriye sunulan, kesinleşmiş bir sürümü yok.');
      const [juror] = await eligibleJurors(tx, event.id, [input.jurorId]);
      if (!juror) throw notFound('Jüri üyesi');
      if (await hasTeamTie(tx, event.id, game.teamId, juror.id)) {
        throw invalidState('Jüri üyesi bu oyunun takımında yer aldığı için oyunu değerlendiremez.');
      }
      const [existing] = await tx
        .select({ id: juryEvaluations.id })
        .from(juryEvaluations)
        .where(
          and(
            eq(juryEvaluations.gameVersionId, final.versionId),
            eq(juryEvaluations.jurorId, juror.id),
            eq(juryEvaluations.criteriaSetId, set.id),
          ),
        );
      if (existing) throw conflict('Bu jüri üyesi bu oyuna zaten atanmış.');

      const [created] = await tx
        .insert(juryEvaluations)
        .values({
          eventId: event.id,
          gameVersionId: final.versionId,
          jurorId: juror.id,
          criteriaSetId: set.id,
        })
        .returning({ id: juryEvaluations.id });
      if (!created) throw new Error('Değerlendirme kaydı dönmedi');
      await this.audit.record(tx, actor, {
        action: 'jury_evaluation.assigned',
        entityType: 'jury_evaluation',
        entityId: created.id,
        eventId: event.id,
        details: { gameId: game.id, jurorId: juror.id, versionNumber: final.versionNumber },
      });
      return created;
    });
  }

  /**
   * Her jüri üyesini, kesin sürümü olan her oyuna atar. Zaten atanmış olanlar ve çıkar çatışması olanlar
   * (jüri üyesi o oyunun takımında) atlanır; tekrar çalıştırmak güvenlidir.
   */
  async autoAssign(actor: Actor, event: EventContext) {
    return this.db.transaction(async (tx) => {
      await lockEventForWrite(tx, event.id);
      if ((await readResultsClock(tx, event.id)).announced)
        throw invalidState('Sonuçlar açıklandı. Yeni atama yapılamaz.');
      const set = await requireActiveJurySet(tx, event.id, 'share');
      // Oyun satırları sabit sırayla paylaşımlı kilitlenir: kesin sürüm bu işlem sürerken değişmez.
      await tx
        .select({ id: games.id })
        .from(games)
        .where(eq(games.eventId, event.id))
        .orderBy(asc(games.id))
        .for('share');
      const finals = await loadFinalGames(tx, event.id);
      const jurors = await eligibleJurors(tx, event.id);
      const ties = await teamTieKeys(
        tx,
        event.id,
        jurors.map((juror) => juror.id),
      );

      const pairs = finals.flatMap((game) =>
        jurors.map((juror) => ({ game, juror, conflict: ties.has(tieKey(game.teamId, juror.id)) })),
      );
      const allowed = pairs.filter((pair) => !pair.conflict);
      const inserted =
        allowed.length === 0
          ? []
          : await tx
              .insert(juryEvaluations)
              .values(
                allowed.map(({ game, juror }) => ({
                  eventId: event.id,
                  gameVersionId: game.versionId,
                  jurorId: juror.id,
                  criteriaSetId: set.id,
                })),
              )
              .onConflictDoNothing()
              .returning({ id: juryEvaluations.id });
      const result = {
        assigned: inserted.length,
        alreadyAssigned: allowed.length - inserted.length,
        skippedConflicts: pairs.length - allowed.length,
        games: finals.length,
        jurors: jurors.length,
      };
      await this.audit.record(tx, actor, {
        action: 'jury_evaluation.auto_assigned',
        entityType: 'event',
        entityId: event.id,
        eventId: event.id,
        details: result,
      });
      return result;
    });
  }

  /** Henüz gönderilmemiş (taslak) atamayı kaldırır. Gönderilmiş değerlendirme silinmez; önce gerekçeyle açılır. */
  async remove(actor: Actor, event: EventContext, evaluationId: string) {
    await this.db.transaction(async (tx) => {
      const { game, evaluation } = await lockEvaluation(tx, event.id, evaluationId);
      if ((await readResultsClock(tx, event.id)).announced)
        throw invalidState('Sonuçlar açıklandı. Atama kaldırılamaz.');
      if (evaluation.status === 'submitted') {
        throw invalidState('Gönderilmiş değerlendirme silinemez. Önce gerekçe yazarak yeniden aç.');
      }
      await tx.delete(juryEvaluations).where(eq(juryEvaluations.id, evaluation.id));
      await this.audit.record(tx, actor, {
        action: 'jury_evaluation.unassigned',
        entityType: 'jury_evaluation',
        entityId: evaluation.id,
        eventId: event.id,
        details: { gameId: game.id, jurorId: evaluation.jurorId },
      });
    });
  }

  /**
   * Gönderilmiş değerlendirmeyi, gerekçeyle yeniden açar: jüri üyesi taslağı düzeltip yeniden gönderir.
   * Gönderilen puan başka hiçbir yoldan değişmez. Sonuçlar açıklandıktan ve jüri ödülleri belirlendikten sonra
   * açılmaz: onaylanmış sonuç, arkasındaki puanlarla birlikte korunur.
   */
  async reopen(actor: Actor, event: EventContext, evaluationId: string, input: JuryReopenInput) {
    await this.db.transaction(async (tx) => {
      const { game, evaluation } = await lockEvaluation(tx, event.id, evaluationId);
      if (evaluation.status !== 'submitted') throw invalidState('Bu değerlendirme zaten açık.');

      const [current] = await tx
        .select({ isFinal: gameVersions.isFinal, setStatus: criteriaSets.status })
        .from(gameVersions)
        .innerJoin(criteriaSets, eq(criteriaSets.id, evaluation.criteriaSetId))
        .where(eq(gameVersions.id, evaluation.gameVersionId));
      if (!current?.isFinal || current.setStatus !== 'active') {
        throw invalidState('Bu değerlendirme eski bir ölçüt ya da oyun sürümüne ait; yeniden açılamaz.');
      }
      // Saat kilitlerden sonra okunur: açıklama zamanı bu sorguyla yarışmaz.
      const results = await readResultsClock(tx, event.id);
      if (results.announced) {
        throw invalidState('Sonuçlar açıklandı; gönderilmiş değerlendirmeler değiştirilemez.');
      }
      const [juryAward] = await tx
        .select({ id: awards.id })
        .from(awards)
        .innerJoin(
          awardCategories,
          and(eq(awardCategories.id, awards.categoryId), eq(awardCategories.eventId, awards.eventId)),
        )
        .where(and(eq(awards.eventId, event.id), eq(awardCategories.kind, 'jury')))
        .limit(1);
      if (juryAward) {
        throw invalidState(
          'Jüri ödülleri belirlenmiş. Değerlendirmeyi açmadan önce ödül kazananlarını temizle.',
        );
      }

      await tx
        .update(juryEvaluations)
        .set({ status: 'draft', submittedAt: null, updatedAt: sql`clock_timestamp()` })
        .where(eq(juryEvaluations.id, evaluation.id));
      await this.audit.record(tx, actor, {
        action: 'jury_evaluation.reopened',
        entityType: 'jury_evaluation',
        entityId: evaluation.id,
        eventId: event.id,
        reason: input.reason,
        details: {
          gameId: game.id,
          jurorId: evaluation.jurorId,
          submittedAt: evaluation.submittedAt,
        },
      });
    });
  }
}
