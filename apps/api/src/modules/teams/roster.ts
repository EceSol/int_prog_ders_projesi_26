import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { forbidden, notFound } from '../../common/errors/app-error.js';
import type { DbOrTx, Tx } from '../../db/client.js';
import {
  applications,
  eventSettings,
  participants,
  teamChanges,
  teamMembers,
  users,
} from '../../db/schema/index.js';
import type { RosterEntry, TeamRules } from './distribution.js';

/** Takım kuralları: etkinlik ayarlarından, her seferinde veritabanından okunur. */
export async function loadRules(db: DbOrTx, eventId: string): Promise<TeamRules> {
  const [row] = await db
    .select({
      teamCount: eventSettings.teamCount,
      programmersPerTeam: eventSettings.programmersPerTeam,
      designersPerTeam: eventSettings.designersPerTeam,
    })
    .from(eventSettings)
    .where(eq(eventSettings.eventId, eventId));
  if (!row) throw notFound('Etkinlik ayarları');
  return row;
}

/**
 * Kadro: etkinliğin aktif katılımcıları. `lock` verilirse satırlar paylaşımlı kilitlenir: aynı anda ayrılan
 * katılımcı (satırını FOR UPDATE ile alır) kilit bırakılana kadar bekler, böylece onay sırasında okunan kadro
 * onayla yazılan üyeliklerle aynı kalır. Kimliğe göre sıralanır: kilitler her yerde aynı sırayla alınır.
 */
export async function loadRoster(db: DbOrTx, eventId: string, lock = false): Promise<RosterEntry[]> {
  const query = db
    .select({ participantId: participants.id, category: participants.category })
    .from(participants)
    .where(and(eq(participants.eventId, eventId), eq(participants.status, 'active')))
    .orderBy(asc(participants.id));
  return lock ? query.for('share') : query;
}

export interface PersonInfo {
  participantId: string;
  fullName: string;
  category: 'programmer' | 'designer';
  status: 'active' | 'left' | 'cancelled';
}

/** Katılımcıların görünen adı: başvurudaki ad, yoksa hesaptaki ad. */
export async function loadPeople(db: DbOrTx, eventId: string, ids?: readonly string[]) {
  if (ids && ids.length === 0) return new Map<string, PersonInfo>();
  const rows = await db
    .select({
      participantId: participants.id,
      fullName: sql<string>`coalesce(${applications.fullName}, ${users.name})`,
      category: participants.category,
      status: participants.status,
    })
    .from(participants)
    .innerJoin(applications, eq(applications.id, participants.applicationId))
    .innerJoin(users, eq(users.id, participants.userId))
    .where(and(eq(participants.eventId, eventId), ids ? inArray(participants.id, [...ids]) : undefined));
  return new Map(rows.map((row) => [row.participantId, row] as const));
}

/**
 * İşlemi yapan kişinin bu etkinlikteki aktif katılımcı kaydı. Yetki her istekte veritabanından okunur:
 * etkinlikten ayrılan ya da iptal edilen kişi, rol satırı yerinde kalsa bile buradan geçemez.
 */
export async function requireActiveParticipant(db: DbOrTx, eventId: string, userId: string) {
  const [participant] = await db
    .select({ id: participants.id, category: participants.category })
    .from(participants)
    .where(
      and(
        eq(participants.eventId, eventId),
        eq(participants.userId, userId),
        eq(participants.status, 'active'),
      ),
    );
  if (!participant) throw forbidden();
  return participant;
}

/** Katılımcının şu anki takımı. Takımı yoksa null. */
export async function findActiveTeam(db: DbOrTx, eventId: string, participantId: string) {
  const [row] = await db
    .select({
      memberId: teamMembers.id,
      teamId: teamMembers.teamId,
      category: teamMembers.category,
    })
    .from(teamMembers)
    .where(
      and(
        eq(teamMembers.eventId, eventId),
        eq(teamMembers.participantId, participantId),
        isNull(teamMembers.leftAt),
      ),
    );
  return row ?? null;
}

/**
 * Katılımcı etkinlikten ayrılınca ya da katılımı iptal edilince aktif takım üyeliği aynı işlemde kapanır
 * ve takım değişiklik geçmişine yazılır. Katılımın bittiği işlem (AdmissionService) bunu çağırır.
 */
export async function closeActiveMembership(
  tx: Tx,
  actor: { userId: string },
  participant: { id: string; eventId: string },
  reason: string,
) {
  const [closed] = await tx
    .update(teamMembers)
    .set({ leftAt: sql`now()` })
    .where(and(eq(teamMembers.participantId, participant.id), isNull(teamMembers.leftAt)))
    .returning({ teamId: teamMembers.teamId });
  if (!closed) return;
  await tx.insert(teamChanges).values({
    eventId: participant.eventId,
    participantId: participant.id,
    fromTeamId: closed.teamId,
    toTeamId: null,
    reason,
    changedBy: actor.userId,
  });
}
