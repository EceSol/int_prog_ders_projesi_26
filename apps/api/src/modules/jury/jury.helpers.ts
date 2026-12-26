import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { invalidState } from '../../common/errors/app-error.js';
import type { DbOrTx } from '../../db/client.js';
import {
  criteria,
  criteriaSets,
  eventRoles,
  eventSettings,
  gameVersions,
  games,
  participants,
  teamMembers,
  teams,
  users,
} from '../../db/schema/index.js';

/** Jüri ölçüt kümeleri, aday seçimi kümeleriyle aynı tabloda durur; ikisini `kind` ayırır. */
export const JURY_KIND = 'jury' as const;

export interface ActiveJurySet {
  id: string;
  version: number;
  lockedAt: Date | null;
}

export async function findActiveJurySet(
  db: DbOrTx,
  eventId: string,
  lock?: 'share',
): Promise<ActiveJurySet | undefined> {
  const query = db
    .select({ id: criteriaSets.id, version: criteriaSets.version, lockedAt: criteriaSets.lockedAt })
    .from(criteriaSets)
    .where(
      and(
        eq(criteriaSets.eventId, eventId),
        eq(criteriaSets.kind, JURY_KIND),
        eq(criteriaSets.status, 'active'),
      ),
    )
    .$dynamic();
  const [set] = await (lock ? query.for(lock) : query);
  return set;
}

export async function requireActiveJurySet(db: DbOrTx, eventId: string, lock?: 'share') {
  const set = await findActiveJurySet(db, eventId, lock);
  if (!set) throw invalidState('Önce bir jüri ölçüt kümesi etkinleştirmelisin.');
  return set;
}

export function loadCriteria(db: DbOrTx, eventId: string, setId: string) {
  return db
    .select({
      id: criteria.id,
      name: criteria.name,
      description: criteria.description,
      minScore: criteria.minScore,
      maxScore: criteria.maxScore,
      weight: criteria.weight,
      position: criteria.position,
    })
    .from(criteria)
    .where(and(eq(criteria.eventId, eventId), eq(criteria.setId, setId)))
    .orderBy(asc(criteria.position), asc(criteria.name));
}

/**
 * Puanlayabilecek jüri üyeleri: etkinlikte jüri rolü olan etkin kullanıcılar (kimliğe göre sıralı).
 * Rolü alınan ya da hesabı kapanan kişi puanlama uçlarına giremez.
 */
export async function eligibleJurors(db: DbOrTx, eventId: string, userIds?: readonly string[]) {
  if (userIds && userIds.length === 0) return [];
  return db
    .select({ id: users.id, name: users.name })
    .from(eventRoles)
    .innerJoin(users, eq(users.id, eventRoles.userId))
    .where(
      and(
        eq(eventRoles.eventId, eventId),
        eq(eventRoles.role, 'jury'),
        eq(users.status, 'active'),
        userIds ? inArray(users.id, [...userIds]) : undefined,
      ),
    )
    .orderBy(asc(users.name), asc(users.id));
}

export interface FinalGame {
  gameId: string;
  title: string;
  slug: string;
  teamId: string;
  teamName: string;
  versionId: string;
  versionNumber: number;
}

/**
 * Jüriye sunulabilen oyunlar: kesinleştirilmiş (is_final) ve taramadan geçmiş (ready) sürümü olanlar.
 * Jüri bu sürümü puanlar; sürüm sonradan değişirse eski sürümün puanı sıralamaya girmez.
 * `gameId` verilirse yalnızca o oyun.
 */
export async function loadFinalGames(db: DbOrTx, eventId: string, gameId?: string): Promise<FinalGame[]> {
  return db
    .select({
      gameId: games.id,
      title: games.title,
      slug: games.slug,
      teamId: games.teamId,
      teamName: teams.name,
      versionId: gameVersions.id,
      versionNumber: gameVersions.version,
    })
    .from(games)
    .innerJoin(teams, and(eq(teams.id, games.teamId), eq(teams.eventId, games.eventId)))
    .innerJoin(
      gameVersions,
      and(
        eq(gameVersions.gameId, games.id),
        eq(gameVersions.eventId, games.eventId),
        eq(gameVersions.isFinal, true),
        eq(gameVersions.status, 'ready'),
      ),
    )
    .where(and(eq(games.eventId, eventId), gameId ? eq(games.id, gameId) : undefined))
    .orderBy(asc(games.title), asc(games.id));
}

/** Kesinleşmiş sürümü olmayan (henüz jüriye gidemeyen) oyunlar. */
export async function loadNotReadyGames(db: DbOrTx, eventId: string) {
  return db
    .select({ gameId: games.id, title: games.title, teamName: teams.name })
    .from(games)
    .innerJoin(teams, and(eq(teams.id, games.teamId), eq(teams.eventId, games.eventId)))
    .where(
      and(
        eq(games.eventId, eventId),
        sql`not exists (
          select 1 from game_versions v
          where v.game_id = ${games.id} and v.is_final and v.status = 'ready'
        )`,
      ),
    )
    .orderBy(asc(games.title), asc(games.id));
}

/**
 * Kişi bu takımın üyesi ya da eski üyesi mi? Çıkar çatışması: jüri kendi takımının oyununu puanlayamaz,
 * kendi takımının oyununa halk oyu veremez. Takımdan ayrılmış olmak çatışmayı kaldırmaz: oyun o takımla yapıldı.
 */
export async function hasTeamTie(db: DbOrTx, eventId: string, teamId: string, userId: string) {
  const [row] = await db
    .select({ id: teamMembers.id })
    .from(teamMembers)
    .innerJoin(
      participants,
      and(eq(participants.id, teamMembers.participantId), eq(participants.eventId, teamMembers.eventId)),
    )
    .where(
      and(eq(teamMembers.eventId, eventId), eq(teamMembers.teamId, teamId), eq(participants.userId, userId)),
    )
    .limit(1);
  return Boolean(row);
}

/** Verilen kişilerin üyesi olduğu (ya da olduğu) takımlar: "takım:kişi" anahtarlarıyla. */
export async function teamTieKeys(db: DbOrTx, eventId: string, userIds: readonly string[]) {
  if (userIds.length === 0) return new Set<string>();
  const rows = await db
    .select({ teamId: teamMembers.teamId, userId: participants.userId })
    .from(teamMembers)
    .innerJoin(
      participants,
      and(eq(participants.id, teamMembers.participantId), eq(participants.eventId, teamMembers.eventId)),
    )
    .where(and(eq(teamMembers.eventId, eventId), inArray(participants.userId, [...userIds])));
  return new Set(rows.map((row) => `${row.teamId}:${row.userId}`));
}

export const tieKey = (teamId: string, userId: string) => `${teamId}:${userId}`;

export interface ResultsClock {
  /** Planlanan ya da gerçekleşen açıklanma zamanı; boşsa planlanmamış. */
  announcesAt: Date | null;
  /** Zamanı geldi mi? Karşılaştırma veritabanı saatiyle, bu sorgunun içinde yapılır. */
  announced: boolean;
}

/**
 * Sonuçlar açıklandı mı? "Açıklandı" saklanan bir bayrak değil, her okumada hesaplanan bir durumdur:
 * jüri sonuç zamanı veritabanı saatini geçtiyse sonuçlar herkese açıktır. Zamanı gelince bayrağı çevirecek
 * bir iş olmadığı için erken ya da geç açılma olmaz.
 */
export async function readResultsClock(db: DbOrTx, eventId: string): Promise<ResultsClock> {
  const [row] = await db
    .select({
      announcesAt: eventSettings.juryResultsAt,
      announced: sql<boolean>`coalesce(${eventSettings.juryResultsAt} <= clock_timestamp(), false)`,
    })
    .from(eventSettings)
    .where(eq(eventSettings.eventId, eventId));
  if (!row) throw invalidState('Etkinlik ayarları bulunamadı.');
  return row;
}

export type VotingState = 'unset' | 'not_open' | 'open' | 'closed';

export interface VotingWindow {
  startsAt: Date | null;
  endsAt: Date | null;
  state: VotingState;
}

/** Oylama penceresi ve durumu, veritabanı saatiyle. */
export async function readVotingWindow(db: DbOrTx, eventId: string): Promise<VotingWindow> {
  const [row] = await db
    .select({
      startsAt: eventSettings.votingStartsAt,
      endsAt: eventSettings.votingEndsAt,
      state: sql<VotingState>`case
        when ${eventSettings.votingStartsAt} is null or ${eventSettings.votingEndsAt} is null then 'unset'
        when clock_timestamp() < ${eventSettings.votingStartsAt} then 'not_open'
        when clock_timestamp() < ${eventSettings.votingEndsAt} then 'open'
        else 'closed' end`,
    })
    .from(eventSettings)
    .where(eq(eventSettings.eventId, eventId));
  if (!row) throw invalidState('Etkinlik ayarları bulunamadı.');
  return row;
}

export const VOTING_STATE_MESSAGES: Record<Exclude<VotingState, 'open'>, string> = {
  unset: 'Halk oylaması için başlangıç ve bitiş zamanı henüz belirlenmedi.',
  not_open: 'Halk oylaması henüz başlamadı.',
  closed: 'Halk oylaması sona erdi.',
};
