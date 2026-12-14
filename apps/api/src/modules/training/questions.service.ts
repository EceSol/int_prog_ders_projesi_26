import type { AnswerInput, QuestionInput } from '@gamejam/shared';
import { Inject, Injectable } from '@nestjs/common';
import { and, asc, count, eq } from 'drizzle-orm';
import type { Actor, EventContext } from '../../common/access/access.js';
import { forbidden, invalidState, notFound } from '../../common/errors/app-error.js';
import { DB, type Db } from '../../db/client.js';
import { trainingQuestions, users } from '../../db/schema/index.js';
import { assertCanManage, findActiveParticipant, loadTraining } from './training-access.js';

/** Bir katılımcı bir eğitime en fazla bu kadar soru sorabilir (sınırsız yazı yığılmasın). */
const MAX_QUESTIONS_PER_PERSON = 20;

/** Soru–cevap: katılımcı sorar, eğitimin ekibi (ve organizatör) cevaplar. */
@Injectable()
export class QuestionsService {
  constructor(@Inject(DB) private readonly db: Db) {}

  /**
   * Soranın adı yalnızca ekibe, organizatöre ve sorunun sahibine görünür; öteki katılımcılar "Bir katılımcı" görür.
   */
  async list(actor: Actor, event: EventContext, trainingId: string) {
    await loadTraining(this.db, event.id, trainingId);
    const rows = await this.db
      .select({
        id: trainingQuestions.id,
        authorId: trainingQuestions.authorId,
        authorName: users.name,
        body: trainingQuestions.body,
        answer: trainingQuestions.answer,
        answeredAt: trainingQuestions.answeredAt,
        createdAt: trainingQuestions.createdAt,
      })
      .from(trainingQuestions)
      .innerJoin(users, eq(users.id, trainingQuestions.authorId))
      .where(and(eq(trainingQuestions.trainingId, trainingId), eq(trainingQuestions.eventId, event.id)))
      .orderBy(asc(trainingQuestions.createdAt), asc(trainingQuestions.id));
    const manager = await this.canManage(actor, event, trainingId);
    return rows.map(({ authorId, authorName, ...question }) => ({
      ...question,
      mine: authorId === actor.userId,
      authorName: manager || authorId === actor.userId ? authorName : 'Bir katılımcı',
    }));
  }

  async ask(actor: Actor, event: EventContext, trainingId: string, input: QuestionInput) {
    return this.db.transaction(async (tx) => {
      const training = await loadTraining(tx, event.id, trainingId);
      if (training.status === 'cancelled') throw invalidState('İptal edilen eğitime soru sorulamaz.');
      if (!(await findActiveParticipant(tx, event.id, actor.userId))) {
        throw forbidden(); // Soru sormak katılımcıya özeldir.
      }
      const [asked] = await tx
        .select({ total: count() })
        .from(trainingQuestions)
        .where(
          and(eq(trainingQuestions.trainingId, trainingId), eq(trainingQuestions.authorId, actor.userId)),
        );
      if ((asked?.total ?? 0) >= MAX_QUESTIONS_PER_PERSON) {
        throw invalidState(`Bu eğitime en fazla ${MAX_QUESTIONS_PER_PERSON} soru sorabilirsin.`);
      }
      const [row] = await tx
        .insert(trainingQuestions)
        .values({ eventId: event.id, trainingId, authorId: actor.userId, body: input.body })
        .returning({ id: trainingQuestions.id });
      return row;
    });
  }

  async answer(
    actor: Actor,
    event: EventContext,
    trainingId: string,
    questionId: string,
    input: AnswerInput,
  ) {
    await assertCanManage(this.db, actor, event, trainingId);
    const [row] = await this.db
      .update(trainingQuestions)
      .set({ answer: input.answer, answeredBy: actor.userId, answeredAt: new Date() })
      .where(
        and(
          eq(trainingQuestions.id, questionId),
          eq(trainingQuestions.trainingId, trainingId),
          eq(trainingQuestions.eventId, event.id),
        ),
      )
      .returning({ id: trainingQuestions.id });
    if (!row) throw notFound('Soru');
    return row;
  }

  private async canManage(actor: Actor, event: EventContext, trainingId: string) {
    try {
      await assertCanManage(this.db, actor, event, trainingId);
      return true;
    } catch {
      return false;
    }
  }
}
