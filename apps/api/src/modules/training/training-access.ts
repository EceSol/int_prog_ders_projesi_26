import { and, eq } from 'drizzle-orm';
import type { Actor, EventContext } from '../../common/access/access.js';
import { forbidden, notFound } from '../../common/errors/app-error.js';
import type { DbOrTx } from '../../db/client.js';
import { participants, trainings, trainingStaff } from '../../db/schema/index.js';

export type TrainingRow = typeof trainings.$inferSelect;

/** Sistem yöneticisi etkinlikte organizatör gibi davranır (kapı görevlisi de öyle geçirir). */
export const isOrganizer = (actor: Pick<Actor, 'isAdmin'>, event: Pick<EventContext, 'roles'>) =>
  actor.isAdmin || event.roles.includes('organizer');

/** Etkinlikteki eğitim. Başka etkinliğin ya da olmayan eğitim için aynı cevap: bulunamadı. */
export async function loadTraining(
  db: DbOrTx,
  eventId: string,
  trainingId: string,
  lock?: 'no key update',
): Promise<TrainingRow> {
  const query = db
    .select()
    .from(trainings)
    .where(and(eq(trainings.id, trainingId), eq(trainings.eventId, eventId)));
  const [row] = lock ? await query.for(lock) : await query;
  if (!row) throw notFound('Eğitim');
  return row;
}

export async function isTeamMember(db: DbOrTx, trainingId: string, userId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: trainingStaff.id })
    .from(trainingStaff)
    .where(and(eq(trainingStaff.trainingId, trainingId), eq(trainingStaff.userId, userId)));
  return Boolean(row);
}

/**
 * Eğitimi yönetebilen: organizatör ya da o eğitimin ekibi. Öteki eğitmenler bu eğitimde yalnızca okuyabilir.
 * Etkinlik rolü kapıda denetlenir; bu, "hangi eğitim" sorusunun cevabıdır.
 */
export async function assertCanManage(
  db: DbOrTx,
  actor: Actor,
  event: EventContext,
  trainingId: string,
): Promise<void> {
  if (isOrganizer(actor, event)) return;
  if (!(await isTeamMember(db, trainingId, actor.userId))) throw forbidden();
}

/** Etkinlikte hâlâ aktif olan katılımcı kaydı; ayrılmış ya da çıkarılmış kişi yoktur. */
export async function findActiveParticipant(db: DbOrTx, eventId: string, userId: string) {
  const [row] = await db
    .select()
    .from(participants)
    .where(
      and(
        eq(participants.eventId, eventId),
        eq(participants.userId, userId),
        eq(participants.status, 'active'),
      ),
    );
  return row;
}
