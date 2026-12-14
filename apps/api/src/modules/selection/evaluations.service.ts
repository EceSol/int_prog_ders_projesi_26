import type { EvaluationDraftInput } from '@gamejam/shared';
import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { Actor, EventContext } from '../../common/access/access.js';
import { AuditService } from '../../common/audit/audit.service.js';
import { AppError, invalidState, notFound } from '../../common/errors/app-error.js';
import { DB, type Db, type Tx } from '../../db/client.js';
import {
  applications,
  criteria,
  criteriaSets,
  evaluationScores,
  evaluatorAssignments,
  users,
} from '../../db/schema/index.js';

type CriterionRow = Pick<typeof criteria.$inferSelect, 'id' | 'name' | 'minScore' | 'maxScore'>;

@Injectable()
export class EvaluationsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly audit: AuditService,
  ) {}

  /** Taslak: eksik ölçüt olabilir, ama girilen her puan ölçütün aralığında olmalı. Not ve puanlar baştan yazılır. */
  async saveDraft(actor: Actor, event: EventContext, assignmentId: string, input: EvaluationDraftInput) {
    await this.db.transaction(async (tx) => {
      const assignment = await this.lockOwnPending(tx, event.id, actor.userId, assignmentId);
      const rows = await this.loadCriteria(tx, event.id, assignment.criteriaSetId);
      this.validateScores(rows, input.scores, false);
      await this.assertEvaluable(tx, event.id, assignment);
      await this.writeScores(tx, event.id, assignment.id, input);
    });
  }

  /**
   * Gönderme: bütün ölçütler dolu ve aralıkta olmalı. Gönderilen atama bir daha değişmez.
   * İlk gönderim ölçüt kümesini kilitler; kilitli küme düzenlenemez, değişiklik yeni sürümle yapılır.
   */
  async submit(actor: Actor, event: EventContext, assignmentId: string, input: EvaluationDraftInput) {
    await this.db.transaction(async (tx) => {
      const assignment = await this.lockOwnPending(tx, event.id, actor.userId, assignmentId);
      const rows = await this.loadCriteria(tx, event.id, assignment.criteriaSetId);
      this.validateScores(rows, input.scores, true);

      // Küme kilidi: güncel sürüm değişmiş olabilir; bu yüzden durum kilit alındıktan sonra yeniden okunur.
      await tx
        .update(criteriaSets)
        .set({ lockedAt: sql`now()` })
        .where(
          and(
            eq(criteriaSets.id, assignment.criteriaSetId),
            eq(criteriaSets.status, 'active'),
            isNull(criteriaSets.lockedAt),
          ),
        );
      await this.assertEvaluable(tx, event.id, assignment);

      await this.writeScores(tx, event.id, assignment.id, input);
      await tx
        .update(evaluatorAssignments)
        .set({ status: 'submitted', submittedAt: sql`now()` })
        .where(eq(evaluatorAssignments.id, assignment.id));
      // Puanlar ve not denetim kaydına yazılmaz: yalnızca gönderildiği.
      await this.audit.record(tx, actor, {
        action: 'evaluation.submitted',
        entityType: 'application',
        entityId: assignment.applicationId,
        eventId: event.id,
      });
    });
  }

  /**
   * Bağımsızlık kuralı: bir başvuruda kendi puanını göndermeden başkalarının puanını ve özel notunu göremezsin.
   * Gönderdikten sonra yalnızca aynı ölçüt sürümüyle gönderilmiş puanlar görünür; bekleyen taslaklar hiçbir zaman.
   */
  async listForApplication(actor: Actor, event: EventContext, applicationId: string) {
    const [application] = await this.db
      .select({ id: applications.id })
      .from(applications)
      .where(and(eq(applications.id, applicationId), eq(applications.eventId, event.id)));
    if (!application) throw notFound('Başvuru');

    const mine = await this.db
      .select({ criteriaSetId: evaluatorAssignments.criteriaSetId })
      .from(evaluatorAssignments)
      .where(
        and(
          eq(evaluatorAssignments.eventId, event.id),
          eq(evaluatorAssignments.applicationId, application.id),
          eq(evaluatorAssignments.evaluatorId, actor.userId),
          eq(evaluatorAssignments.status, 'submitted'),
        ),
      );
    if (mine.length === 0) {
      throw new AppError(
        'FORBIDDEN',
        'Başkalarının puanlarını görmek için önce kendi puanını göndermelisin.',
      );
    }
    const setIds = [...new Set(mine.map((row) => row.criteriaSetId))];

    const [sets, criteriaRows, evaluations] = await Promise.all([
      this.db
        .select({ id: criteriaSets.id, version: criteriaSets.version })
        .from(criteriaSets)
        .where(inArray(criteriaSets.id, setIds)),
      this.db
        .select({
          id: criteria.id,
          setId: criteria.setId,
          name: criteria.name,
          minScore: criteria.minScore,
          maxScore: criteria.maxScore,
          weight: criteria.weight,
        })
        .from(criteria)
        .where(inArray(criteria.setId, setIds))
        .orderBy(asc(criteria.position)),
      this.db
        .select({
          assignmentId: evaluatorAssignments.id,
          setId: evaluatorAssignments.criteriaSetId,
          evaluatorId: evaluatorAssignments.evaluatorId,
          evaluatorName: users.name,
          privateNote: evaluatorAssignments.privateNote,
          submittedAt: evaluatorAssignments.submittedAt,
        })
        .from(evaluatorAssignments)
        .innerJoin(users, eq(users.id, evaluatorAssignments.evaluatorId))
        .where(
          and(
            eq(evaluatorAssignments.eventId, event.id),
            eq(evaluatorAssignments.applicationId, application.id),
            inArray(evaluatorAssignments.criteriaSetId, setIds),
            eq(evaluatorAssignments.status, 'submitted'),
          ),
        )
        .orderBy(asc(evaluatorAssignments.submittedAt)),
    ]);
    const scores =
      evaluations.length === 0
        ? []
        : await this.db
            .select({
              assignmentId: evaluationScores.assignmentId,
              criterionId: evaluationScores.criterionId,
              score: evaluationScores.score,
            })
            .from(evaluationScores)
            .where(
              inArray(
                evaluationScores.assignmentId,
                evaluations.map((row) => row.assignmentId),
              ),
            );

    return {
      applicationId: application.id,
      criteriaSets: sets
        .sort((a, b) => b.version - a.version)
        .map((set) => ({
          id: set.id,
          version: set.version,
          criteria: criteriaRows.filter((row) => row.setId === set.id),
          evaluations: evaluations
            .filter((row) => row.setId === set.id)
            .map((row) => ({
              assignmentId: row.assignmentId,
              evaluatorName: row.evaluatorName,
              mine: row.evaluatorId === actor.userId,
              privateNote: row.privateNote,
              submittedAt: row.submittedAt,
              scores: Object.fromEntries(
                scores
                  .filter((score) => score.assignmentId === row.assignmentId)
                  .map((score) => [score.criterionId, score.score]),
              ),
            })),
        })),
    };
  }

  /** Atamayı kilitli okur; yalnızca kendi, bekleyen atamasını değiştirebilirsin. */
  private async lockOwnPending(tx: Tx, eventId: string, userId: string, assignmentId: string) {
    const [assignment] = await tx
      .select()
      .from(evaluatorAssignments)
      .where(
        and(
          eq(evaluatorAssignments.id, assignmentId),
          eq(evaluatorAssignments.eventId, eventId),
          eq(evaluatorAssignments.evaluatorId, userId),
        ),
      )
      .for('update');
    if (!assignment) throw notFound('Atama');
    if (assignment.status === 'submitted') throw invalidState('Gönderilen puan değiştirilemez.');
    if (assignment.status === 'recused') throw invalidState('Bu atamadan çekildin.');
    return assignment;
  }

  private loadCriteria(tx: Tx, eventId: string, setId: string): Promise<CriterionRow[]> {
    return tx
      .select({
        id: criteria.id,
        name: criteria.name,
        minScore: criteria.minScore,
        maxScore: criteria.maxScore,
      })
      .from(criteria)
      .where(and(eq(criteria.eventId, eventId), eq(criteria.setId, setId)))
      .orderBy(asc(criteria.position));
  }

  /** Puanlanan sürüm hâlâ güncel mi, başvuru hâlâ değerlendirmede mi. Küme ve başvuru satırları paylaşımlı kilitlenir. */
  private async assertEvaluable(
    tx: Tx,
    eventId: string,
    assignment: { criteriaSetId: string; applicationId: string },
  ) {
    const [set] = await tx
      .select({ status: criteriaSets.status })
      .from(criteriaSets)
      .where(eq(criteriaSets.id, assignment.criteriaSetId))
      .for('share');
    if (set?.status !== 'active') {
      throw invalidState('Ölçütler güncellendi; bu atama artık puanlanamaz. Yeni atamanı kullan.');
    }
    const [application] = await tx
      .select({ status: applications.status })
      .from(applications)
      .where(and(eq(applications.id, assignment.applicationId), eq(applications.eventId, eventId)))
      .for('share');
    if (application?.status !== 'in_review') {
      throw invalidState('Bu başvuru artık değerlendirilemiyor.');
    }
  }

  private validateScores(rows: readonly CriterionRow[], scores: Record<string, number>, requireAll: boolean) {
    const fields: Record<string, string[]> = {};
    const byId = new Map(rows.map((row) => [row.id, row]));
    for (const [criterionId, score] of Object.entries(scores)) {
      const criterion = byId.get(criterionId);
      if (!criterion) fields[`scores.${criterionId}`] = ['Bu ölçüt bu atamaya ait değil'];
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

  private async writeScores(tx: Tx, eventId: string, assignmentId: string, input: EvaluationDraftInput) {
    await tx.delete(evaluationScores).where(eq(evaluationScores.assignmentId, assignmentId));
    const entries = Object.entries(input.scores);
    if (entries.length > 0) {
      await tx
        .insert(evaluationScores)
        .values(entries.map(([criterionId, score]) => ({ eventId, assignmentId, criterionId, score })));
    }
    await tx
      .update(evaluatorAssignments)
      .set({ privateNote: input.privateNote })
      .where(eq(evaluatorAssignments.id, assignmentId));
  }
}
