import { and, desc, eq, isNull, or } from 'drizzle-orm';
import { AppError } from '../../common/errors/app-error.js';
import { formatIstanbul } from '../../common/time.js';
import type { DbOrTx } from '../../db/client.js';
import { deadlineExtensions, jams, participants, teamMembers, teams } from '../../db/schema/index.js';

export type JamRow = typeof jams.$inferSelect;

/** unset: takvim girilmemiş · upcoming: jam başlamadı · open: teslim açık · closed: son tarih geçti */
export type JamPhase = 'unset' | 'upcoming' | 'open' | 'closed';

export const loadJam = async (db: DbOrTx, eventId: string): Promise<JamRow | undefined> =>
  (await db.select().from(jams).where(eq(jams.eventId, eventId)))[0];

export function jamPhase(
  jam: Pick<JamRow, 'startsAt'> | undefined,
  deadline: Date | undefined,
  now: Date,
): JamPhase {
  if (!jam || !deadline) return 'unset';
  if (now < jam.startsAt) return 'upcoming';
  return now > deadline ? 'closed' : 'open';
}

export interface EffectiveDeadline {
  deadline: Date;
  /** Jam'in genel son tarihinden daha geç bir uzatma uygulanıyor mu? */
  extended: boolean;
}

/**
 * Bir takımın geçerli son tarihi: jam'in son tarihi ile ona uygulanan (kendi takımına ya da herkese verilmiş)
 * uzatmaların en geçi. teamId null ise yalnızca herkese verilen uzatmalar sayılır.
 * Etkinlik kilidi altında çağrılırsa uzatma ekleyen işlemle yarışmaz: uzatmalar da aynı kilitle yazılır.
 */
export async function effectiveDeadline(
  db: DbOrTx,
  eventId: string,
  teamId: string | null,
  jam: Pick<JamRow, 'submissionDeadline'>,
): Promise<EffectiveDeadline> {
  const [latest] = await db
    .select({ at: deadlineExtensions.newDeadline })
    .from(deadlineExtensions)
    .where(
      and(
        eq(deadlineExtensions.eventId, eventId),
        teamId === null
          ? isNull(deadlineExtensions.teamId)
          : or(isNull(deadlineExtensions.teamId), eq(deadlineExtensions.teamId, teamId)),
      ),
    )
    .orderBy(desc(deadlineExtensions.newDeadline))
    .limit(1);
  if (latest && latest.at > jam.submissionDeadline) return { deadline: latest.at, extended: true };
  return { deadline: jam.submissionDeadline, extended: false };
}

export const deadlineError = (deadline: Date) =>
  new AppError('DEADLINE_PASSED', `Teslim süresi ${formatIstanbul(deadline)} tarihinde doldu.`);

export interface ActiveTeam {
  teamId: string;
  name: string;
  number: number;
}

/**
 * Kişinin etkinlikteki takımı. Yalnızca etkin üyelik sayılır: takımdan ayrılmış (left_at dolu) ya da etkinlikten
 * ayrılmış/iptal edilmiş kişi hiçbir takımın üyesi değildir. Yetki her istekte buradan, veritabanından okunur.
 */
export async function findActiveTeam(
  db: DbOrTx,
  userId: string,
  eventId: string,
): Promise<ActiveTeam | undefined> {
  const [row] = await db
    .select({ teamId: teams.id, name: teams.name, number: teams.number })
    .from(teamMembers)
    .innerJoin(participants, eq(participants.id, teamMembers.participantId))
    .innerJoin(teams, eq(teams.id, teamMembers.teamId))
    .where(
      and(
        eq(teamMembers.eventId, eventId),
        isNull(teamMembers.leftAt),
        eq(participants.userId, userId),
        eq(participants.status, 'active'),
      ),
    );
  return row;
}
