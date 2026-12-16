import type { JuryEvaluationInput } from '@gamejam/shared';
import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import type { Actor, EventContext } from '../../common/access/access.js';
import { AuditService } from '../../common/audit/audit.service.js';
import { AppError, invalidState, notFound } from '../../common/errors/app-error.js';
import { DB, type Db, type Tx } from '../../db/client.js';
import {
  criteria,
  criteriaSets,
  gameVersions,
  games,
  juryEvaluations,
  juryScores,
  teams,
} from '../../db/schema/index.js';
import { lockEvaluation } from './jury-evaluation-lock.js';
import { hasTeamTie, loadCriteria, readResultsClock } from './jury.helpers.js';

type CriterionRow = Pick<typeof criteria.$inferSelect, 'id' | 'name' | 'minScore' | 'maxScore'>;

@Injectable()
export class JuryEvaluationsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly audit: AuditService,
  ) {}

  /**
   * Jüri üyesinin kendi değerlendirmeleri. Başkasının değerlendirmesi, puanı ve geri bildirimi hiçbir yoldan
   * görünmez: sorgu her zaman "juror_id = ben" ile başlar (kabul testi 14).
   */
  async listMine(actor: Actor, event: EventContext) {
    const rows = await this.db
      .select({
        id: juryEvaluations.id,
        status: juryEvaluations.status,
        submittedAt: juryEvaluations.submittedAt,
        gameId: games.id,
        gameTitle: games.title,
        teamName: teams.name,
        versionNumber: gameVersions.version,
        versionIsFinal: gameVersions.isFinal,
        versionStatus: gameVersions.status,
        setVersion: criteriaSets.version,
        setStatus: criteriaSets.status,
      })
      .from(juryEvaluations)
      .innerJoin(
        gameVersions,
        and(
          eq(gameVersions.id, juryEvaluations.gameVersionId),
          eq(gameVersions.eventId, juryEvaluations.eventId),
        ),
      )
      .innerJoin(games, and(eq(games.id, gameVersions.gameId), eq(games.eventId, gameVersions.eventId)))
      .innerJoin(teams, and(eq(teams.id, games.teamId), eq(teams.eventId, games.eventId)))
      .innerJoin(
        criteriaSets,
        and(
          eq(criteriaSets.id, juryEvaluations.criteriaSetId),
          eq(criteriaSets.eventId, juryEvaluations.eventId),
        ),
      )
      .where(and(eq(juryEvaluations.eventId, event.id), eq(juryEvaluations.jurorId, actor.userId)))
      .orderBy(asc(games.title), asc(criteriaSets.version), asc(juryEvaluations.id));

    return {
      items: rows.map((row) => ({
        id: row.id,
        status: row.status,
        submittedAt: row.submittedAt,
        game: { id: row.gameId, title: row.gameTitle, teamName: row.teamName },
        versionNumber: row.versionNumber,
        criteriaVersion: row.setVersion,
        /** Oyunun kesin sürümüne ve etkin ölçüt sürümüne bağlı: yalnızca bu değerlendirmeler puanlanabilir. */
        current: row.versionIsFinal && row.versionStatus === 'ready' && row.setStatus === 'active',
      })),
    };
  }

  async getMine(actor: Actor, event: EventContext, evaluationId: string) {
    const [row] = await this.db
      .select({
        evaluation: juryEvaluations,
        game: games,
        version: gameVersions,
        teamName: teams.name,
        setVersion: criteriaSets.version,
        setStatus: criteriaSets.status,
      })
      .from(juryEvaluations)
      .innerJoin(
        gameVersions,
        and(
          eq(gameVersions.id, juryEvaluations.gameVersionId),
          eq(gameVersions.eventId, juryEvaluations.eventId),
        ),
      )
      .innerJoin(games, and(eq(games.id, gameVersions.gameId), eq(games.eventId, gameVersions.eventId)))
      .innerJoin(teams, and(eq(teams.id, games.teamId), eq(teams.eventId, games.eventId)))
      .innerJoin(
        criteriaSets,
        and(
          eq(criteriaSets.id, juryEvaluations.criteriaSetId),
          eq(criteriaSets.eventId, juryEvaluations.eventId),
        ),
      )
      .where(
        and(
          eq(juryEvaluations.id, evaluationId),
          eq(juryEvaluations.eventId, event.id),
          eq(juryEvaluations.jurorId, actor.userId),
        ),
      );
    if (!row) throw notFound('Değerlendirme');

    const [criteriaRows, scoreRows, results] = await Promise.all([
      loadCriteria(this.db, event.id, row.evaluation.criteriaSetId),
      this.db
        .select({ criterionId: juryScores.criterionId, score: juryScores.score })
        .from(juryScores)
        .where(eq(juryScores.evaluationId, row.evaluation.id)),
      readResultsClock(this.db, event.id),
    ]);
    const { evaluation, game, version } = row;
    return {
      id: evaluation.id,
      status: evaluation.status,
      submittedAt: evaluation.submittedAt,
      feedback: evaluation.feedback,
      announced: results.announced,
      current: version.isFinal && version.status === 'ready' && row.setStatus === 'active',
      criteriaVersion: row.setVersion,
      criteria: criteriaRows,
      scores: Object.fromEntries(scoreRows.map((score) => [score.criterionId, score.score])),
      game: {
        id: game.id,
        title: game.title,
        slug: game.slug,
        published: game.status === 'published' && version.isPublished,
        description: game.description,
        genre: game.genre,
        engine: game.engine,
        technologies: game.technologies,
        videoUrl: game.videoUrl,
        sourceUrl: game.sourceUrl,
        instructions: game.instructions,
        teamName: row.teamName,
      },
      version: {
        id: version.id,
        number: version.version,
        notes: version.notes,
        downloadUrl: version.downloadUrl,
        isPlayableInBrowser: version.isPlayableInBrowser,
        hasBuildFile: version.buildFileId !== null,
        submittedAt: version.submittedAt,
      },
    };
  }

  /** Taslak: eksik ölçüt olabilir, ama girilen her puan ölçütün aralığında olmalı. Puanlar ve geri bildirim baştan yazılır. */
  async saveDraft(actor: Actor, event: EventContext, evaluationId: string, input: JuryEvaluationInput) {
    await this.db.transaction(async (tx) => {
      const { game, evaluation } = await this.lockOwn(tx, event, actor, evaluationId);
      const rows = await loadCriteria(tx, event.id, evaluation.criteriaSetId);
      this.validateScores(rows, input.scores, false);
      await this.assertEvaluable(tx, event.id, actor.userId, game, evaluation);
      await this.writeScores(tx, event.id, evaluation.id, input);
    });
  }

  /**
   * Gönderme: bütün ölçütler dolu ve aralıkta olmalı. Gönderilen değerlendirme kilitlenir; yalnızca organizatör,
   * gerekçeyle ve denetim kaydıyla yeniden açabilir. İlk gönderim ölçüt kümesini de kilitler: kilitli küme
   * düzenlenemez, değişiklik yeni sürümle yapılır.
   */
  async submit(actor: Actor, event: EventContext, evaluationId: string, input: JuryEvaluationInput) {
    await this.db.transaction(async (tx) => {
      const { game, evaluation } = await this.lockOwn(tx, event, actor, evaluationId);
      const rows = await loadCriteria(tx, event.id, evaluation.criteriaSetId);
      this.validateScores(rows, input.scores, true);
      await this.assertEvaluable(tx, event.id, actor.userId, game, evaluation);

      await this.writeScores(tx, event.id, evaluation.id, input);
      // Saat, kilitler alındıktan sonra okunur.
      await tx
        .update(criteriaSets)
        .set({ lockedAt: sql`clock_timestamp()` })
        .where(and(eq(criteriaSets.id, evaluation.criteriaSetId), isNull(criteriaSets.lockedAt)));
      await tx
        .update(juryEvaluations)
        .set({ status: 'submitted', submittedAt: sql`clock_timestamp()` })
        .where(eq(juryEvaluations.id, evaluation.id));
      // Puanlar ve geri bildirim denetim kaydına yazılmaz: yalnızca gönderildiği.
      await this.audit.record(tx, actor, {
        action: 'jury_evaluation.submitted',
        entityType: 'jury_evaluation',
        entityId: evaluation.id,
        eventId: event.id,
        details: { gameId: game.id },
      });
    });
  }

  /** Kendi, açık (taslak) değerlendirmeni kilitler. Gönderilmiş değerlendirme değişmez (kabul testi 14). */
  private async lockOwn(tx: Tx, event: EventContext, actor: Actor, evaluationId: string) {
    const locked = await lockEvaluation(tx, event.id, evaluationId, actor.userId);
    if (locked.evaluation.status === 'submitted') {
      throw invalidState(
        'Gönderilen değerlendirme kilitlidir. Değiştirmek için organizatörden gerekçeyle açmasını iste.',
      );
    }
    return locked;
  }

  /**
   * Puanlanan sürümler hâlâ güncel mi: ölçüt kümesi etkin, oyunun kesin sürümü bu sürüm; jüri üyesi oyunun
   * takımından biri değil; sonuçlar açıklanmamış. Etkinlik kilidi bu işlemde alındığı için ölçüt ve sürüm
   * değişiklikleri araya giremez.
   */
  private async assertEvaluable(
    tx: Tx,
    eventId: string,
    jurorId: string,
    game: { id: string; teamId: string },
    evaluation: { criteriaSetId: string; gameVersionId: string },
  ) {
    const [set] = await tx
      .select({ status: criteriaSets.status })
      .from(criteriaSets)
      .where(eq(criteriaSets.id, evaluation.criteriaSetId));
    if (set?.status !== 'active') {
      throw invalidState(
        'Ölçütler güncellendi; bu değerlendirme artık puanlanamaz. Yeni değerlendirmeni kullan.',
      );
    }
    const [version] = await tx
      .select({ isFinal: gameVersions.isFinal, status: gameVersions.status })
      .from(gameVersions)
      .where(eq(gameVersions.id, evaluation.gameVersionId));
    if (!version?.isFinal || version.status !== 'ready') {
      throw invalidState('Oyunun jüriye sunulan sürümü değişti; bu değerlendirme artık puanlanamaz.');
    }
    if (await hasTeamTie(tx, eventId, game.teamId, jurorId)) {
      throw invalidState('Kendi takımının oyununu değerlendiremezsin.');
    }
    // Saat kilitlerden sonra okunur. Açıklanmış sonucun arkasındaki puanlar artık değişmez.
    if ((await readResultsClock(tx, eventId)).announced) {
      throw invalidState('Sonuçlar açıklandı; değerlendirme artık gönderilemez.');
    }
  }

  private validateScores(rows: readonly CriterionRow[], scores: Record<string, number>, requireAll: boolean) {
    const fields: Record<string, string[]> = {};
    const byId = new Map(rows.map((row) => [row.id, row]));
    for (const [criterionId, score] of Object.entries(scores)) {
      const criterion = byId.get(criterionId);
      if (!criterion) fields[`scores.${criterionId}`] = ['Bu ölçüt bu değerlendirmeye ait değil'];
      else if (score < criterion.minScore || score > criterion.maxScore) {
        fields[`scores.${criterionId}`] = [
          `Puan ${criterion.minScore} ile ${criterion.maxScore} arasında olmalı`,
        ];
      }
    }
    if (requireAll) {
      for (const row of rows) {
        if (!(row.id in scores)) fields[`scores.${row.id}`] = [`“${row.name}” için puan gir`];
      }
    }
    if (Object.keys(fields).length > 0) {
      throw new AppError('VALIDATION_FAILED', 'Bazı puanları düzeltmen gerekiyor.', fields);
    }
  }

  private async writeScores(tx: Tx, eventId: string, evaluationId: string, input: JuryEvaluationInput) {
    await tx.delete(juryScores).where(eq(juryScores.evaluationId, evaluationId));
    const entries = Object.entries(input.scores);
    if (entries.length > 0) {
      await tx
        .insert(juryScores)
        .values(entries.map(([criterionId, score]) => ({ eventId, evaluationId, criterionId, score })));
    }
    await tx
      .update(juryEvaluations)
      .set({ feedback: input.feedback, updatedAt: sql`clock_timestamp()` })
      .where(eq(juryEvaluations.id, evaluationId));
  }
}
