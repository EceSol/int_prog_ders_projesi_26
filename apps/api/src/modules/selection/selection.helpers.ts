import { and, asc, eq, sql } from 'drizzle-orm';
import { invalidState } from '../../common/errors/app-error.js';
import type { DbOrTx, Tx } from '../../db/client.js';
import {
  criteriaSets,
  events,
  eventRoles,
  eventSettings,
  eventStages,
  users,
} from '../../db/schema/index.js';

/**
 * Seçim işlemlerinin ortak kilidi. events satırı "no key update" ile kilitlenir: aynı etkinlikte iki yönetim
 * işlemi (atama, etkinleştirme, liste) sırayla çalışır; başvuru gönderme gibi events'e bakan yabancı anahtar
 * kontrolleri ise engellenmez. Puan göndermek bu kilidi almaz, organizatörler birbirini beklemez.
 */
export async function lockEvent(tx: Tx, eventId: string) {
  await tx.select({ id: events.id }).from(events).where(eq(events.id, eventId)).for('no key update');
}

/**
 * Puanlayabilecek kişiler: etkinlikte organizatör rolü olan etkin kullanıcılar (kimliğe göre sıralı).
 * Rolü alınan ya da hesabı kapanan kişi puanlama uçlarına giremez; ataması da bu yüzden bir "yer" sayılmaz.
 */
export async function eligibleEvaluatorIds(db: DbOrTx, eventId: string): Promise<string[]> {
  const rows = await db
    .select({ id: users.id })
    .from(eventRoles)
    .innerJoin(users, eq(users.id, eventRoles.userId))
    .where(and(eq(eventRoles.eventId, eventId), eq(eventRoles.role, 'organizer'), eq(users.status, 'active')))
    .orderBy(asc(users.id));
  return rows.map((row) => row.id);
}

/**
 * Atama bir değerlendirici yeri tutuyor mu? Gönderilmiş puan her zaman korunur ve sayılır; bekleyen atama
 * yalnızca kişi hâlâ puanlayabiliyorsa sayılır. Çekilmiş atama yer tutmaz.
 */
export function holdsSlot(
  assignment: { status: 'pending' | 'submitted' | 'recused'; evaluatorId: string },
  eligible: ReadonlySet<string>,
) {
  return (
    assignment.status === 'submitted' ||
    (assignment.status === 'pending' && eligible.has(assignment.evaluatorId))
  );
}

export type SelectionSettings = typeof eventSettings.$inferSelect;

export async function readSettings(db: DbOrTx, eventId: string): Promise<SelectionSettings> {
  const [settings] = await db.select().from(eventSettings).where(eq(eventSettings.eventId, eventId));
  if (!settings) throw invalidState('Etkinlik ayarları bulunamadı.');
  return settings;
}

export interface ActiveSet {
  id: string;
  version: number;
}

export async function findActiveSet(
  db: DbOrTx,
  eventId: string,
  lock?: 'share' | 'update',
): Promise<ActiveSet | undefined> {
  const query = db
    .select({ id: criteriaSets.id, version: criteriaSets.version })
    .from(criteriaSets)
    .where(
      and(
        eq(criteriaSets.eventId, eventId),
        eq(criteriaSets.kind, 'selection'),
        eq(criteriaSets.status, 'active'),
      ),
    )
    .$dynamic();
  const [set] = await (lock ? query.for(lock) : query);
  return set;
}

export async function requireActiveSet(db: DbOrTx, eventId: string, lock?: 'share' | 'update') {
  const set = await findActiveSet(db, eventId, lock);
  if (!set) throw invalidState('Önce bir ölçüt kümesi etkinleştirmelisin.');
  return set;
}

/**
 * Başvuru aşaması bitti mi? Karar veritabanı saatiyle verilir (sunucu ya da tarayıcı saatiyle değil).
 * lock verilirse aşama satırı kilitlenir: tarih değiştiren işlem bu kontrolle yarışamaz.
 * null: etkinliğin başvuru takvimi tanımlı değil.
 */
export async function isApplicationStageEnded(
  db: DbOrTx,
  eventId: string,
  lock?: 'share',
): Promise<boolean | null> {
  const query = db
    .select({ ended: sql<boolean>`${eventStages.endsAt} <= clock_timestamp()` })
    .from(eventStages)
    .where(and(eq(eventStages.eventId, eventId), eq(eventStages.stage, 'application')))
    .$dynamic();
  const [row] = await (lock ? query.for(lock) : query);
  return row ? row.ended : null;
}

export async function assertApplicationStageEnded(db: DbOrTx, eventId: string, lock?: 'share') {
  const ended = await isApplicationStageEnded(db, eventId, lock);
  if (ended === null) throw invalidState('Etkinliğin başvuru takvimi tanımlı değil.');
  if (!ended) throw invalidState('Başvuru dönemi bitmeden değerlendirici atanamaz.');
}
