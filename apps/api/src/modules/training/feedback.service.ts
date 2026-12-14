import type { FeedbackInput } from '@gamejam/shared';
import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, inArray } from 'drizzle-orm';
import type { Actor, EventContext } from '../../common/access/access.js';
import { conflict, forbidden, invalidState } from '../../common/errors/app-error.js';
import { databaseNow } from '../../common/time.js';
import { DB, type Db, type DbOrTx } from '../../db/client.js';
import { attendanceRecords, attendanceSessions, trainingFeedback } from '../../db/schema/index.js';
import {
  assertCanManage,
  findActiveParticipant,
  isOrganizer,
  loadTraining,
  type TrainingRow,
} from './training-access.js';

/**
 * Eğitim değerlendirmesi: eğitim bittikten sonra, o eğitimde yoklaması "geldi" ya da "geç" olan katılımcı
 * bir kez 1–5 puan ve yorum verir. Yorumlar adsızdır; kimin verdiği kimseye (organizatöre bile) gösterilmez.
 */
@Injectable()
export class FeedbackService {
  constructor(@Inject(DB) private readonly db: Db) {}

  /** Katılımcıya: verebilir mi, verdiyse ne verdi. Ekip ve organizatöre: adsız liste ve ortalama. */
  async get(actor: Actor, event: EventContext, trainingId: string) {
    const training = await loadTraining(this.db, event.id, trainingId);
    const isManager = isOrganizer(actor, event) || (await this.isTeam(actor, event, trainingId));
    if (isManager) {
      const rows = await this.db
        .select({
          rating: trainingFeedback.rating,
          comment: trainingFeedback.comment,
          createdAt: trainingFeedback.createdAt,
        })
        .from(trainingFeedback)
        .where(and(eq(trainingFeedback.trainingId, trainingId), eq(trainingFeedback.eventId, event.id)))
        .orderBy(desc(trainingFeedback.createdAt));
      const total = rows.reduce((sum, row) => sum + row.rating, 0);
      return {
        kind: 'team' as const,
        count: rows.length,
        average: rows.length > 0 ? Math.round((total / rows.length) * 100) / 100 : null,
        items: rows,
      };
    }
    const participant = await findActiveParticipant(this.db, event.id, actor.userId);
    if (!participant) throw forbidden();
    const [mine] = await this.db
      .select({ rating: trainingFeedback.rating, comment: trainingFeedback.comment })
      .from(trainingFeedback)
      .where(
        and(eq(trainingFeedback.trainingId, trainingId), eq(trainingFeedback.participantId, participant.id)),
      );
    const eligibility = mine ? undefined : await this.blocker(this.db, training, participant.id);
    return {
      kind: 'participant' as const,
      mine: mine ?? null,
      canSubmit: !mine && !eligibility,
      reason: eligibility ?? null,
    };
  }

  async submit(actor: Actor, event: EventContext, trainingId: string, input: FeedbackInput) {
    return this.db.transaction(async (tx) => {
      const training = await loadTraining(tx, event.id, trainingId);
      const participant = await findActiveParticipant(tx, event.id, actor.userId);
      if (!participant) throw forbidden();
      const blocker = await this.blocker(tx, training, participant.id);
      if (blocker) throw invalidState(blocker);
      const [row] = await tx
        .insert(trainingFeedback)
        .values({
          eventId: event.id,
          trainingId,
          participantId: participant.id,
          rating: input.rating,
          comment: input.comment,
        })
        .onConflictDoNothing()
        .returning({ id: trainingFeedback.id });
      if (!row) throw conflict('Bu eğitimi zaten değerlendirdin.');
      return row;
    });
  }

  /** Değerlendirmeyi engelleyen neden; engel yoksa undefined. */
  private async blocker(
    db: DbOrTx,
    training: TrainingRow,
    participantId: string,
  ): Promise<string | undefined> {
    if (training.status === 'cancelled') return 'İptal edilen eğitim değerlendirilemez.';
    const ended = training.status === 'completed' || training.endsAt <= (await databaseNow(db));
    if (!ended) return 'Eğitim bittikten sonra değerlendirebilirsin.';
    const attended = await db
      .select({ id: attendanceRecords.id })
      .from(attendanceRecords)
      .where(
        and(
          eq(attendanceRecords.participantId, participantId),
          inArray(attendanceRecords.status, ['present', 'late']),
          inArray(
            attendanceRecords.sessionId,
            db
              .select({ id: attendanceSessions.id })
              .from(attendanceSessions)
              .where(eq(attendanceSessions.trainingId, training.id)),
          ),
        ),
      )
      .limit(1);
    if (attended.length === 0) return 'Yalnızca bu eğitime katıldığı kaydedilen kişiler değerlendirebilir.';
    return undefined;
  }

  private async isTeam(actor: Actor, event: EventContext, trainingId: string) {
    try {
      await assertCanManage(this.db, actor, event, trainingId);
      return true;
    } catch {
      return false;
    }
  }
}
