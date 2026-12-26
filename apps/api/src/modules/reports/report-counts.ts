import { earningTotalKurus, type EventReport } from '@gamejam/shared';
import { and, count, eq, inArray, isNotNull, ne, sql, type SQL } from 'drizzle-orm';
import type { DbOrTx } from '../../db/client.js';
import {
  applications,
  earningAdjustments,
  earnings,
  games,
  gameVersions,
  teams,
  trainings,
} from '../../db/schema/index.js';

export const countWhere = (filter: SQL) => sql<number>`count(*) filter (where ${filter})::int`;

export const submittedApplication = and(
  ne(applications.status, 'draft'),
  isNotNull(applications.submittedAt),
)!;
export const acceptedApplication = inArray(applications.status, ['confirmed', 'left', 'cancelled']);
export const rejectedApplication = inArray(applications.status, ['rejected', 'quota_filled']);

export const emptyEarnings = () => ({ pendingKurus: 0, approvedKurus: 0, paidKurus: 0, totalKurus: 0 });

export async function earningsByEvent(db: DbOrTx, ids: string[]) {
  const adjustments = db
    .select({
      earningId: earningAdjustments.earningId,
      total: sql<number>`sum(${earningAdjustments.deltaKurus})`.as('delta_total'),
    })
    .from(earningAdjustments)
    .where(inArray(earningAdjustments.eventId, ids))
    .groupBy(earningAdjustments.earningId)
    .as('adjustments');
  const rows = await db
    .select({
      eventId: earnings.eventId,
      status: earnings.status,
      amountKurus: earnings.amountKurus,
      adjustmentKurus: sql`coalesce(${adjustments.total}, 0)`.mapWith(Number),
    })
    .from(earnings)
    .leftJoin(adjustments, eq(adjustments.earningId, earnings.id))
    .where(inArray(earnings.eventId, ids));
  const totals = new Map<string, EventReport['earnings']>();
  for (const row of rows) {
    const current = totals.get(row.eventId) ?? emptyEarnings();
    const amount = earningTotalKurus(row);
    current[`${row.status}Kurus`] += amount;
    current.totalKurus += amount;
    totals.set(row.eventId, current);
  }
  return totals;
}

export const emptyCompetition = () => ({ teams: 0, submitted: 0, finalized: 0, published: 0 });

export async function competitionByEvent(db: DbOrTx, ids: string[]) {
  const versions = db
    .select({
      gameId: gameVersions.gameId,
      finalized: sql<boolean>`bool_or(${gameVersions.isFinal} and ${gameVersions.status} = 'ready')`.as(
        'finalized',
      ),
      published: sql<boolean>`bool_or(${gameVersions.isPublished})`.as('published'),
    })
    .from(gameVersions)
    .where(inArray(gameVersions.eventId, ids))
    .groupBy(gameVersions.gameId)
    .as('versions');
  const rows = await db
    .select({
      eventId: teams.eventId,
      teams: count(),
      submitted: countWhere(isNotNull(versions.gameId)),
      finalized: countWhere(sql`${versions.finalized}`),
      published: countWhere(sql`${games.status} = 'published' and ${versions.published}`),
    })
    .from(teams)
    .leftJoin(games, eq(games.teamId, teams.id))
    .leftJoin(versions, eq(versions.gameId, games.id))
    .where(inArray(teams.eventId, ids))
    .groupBy(teams.eventId);
  return new Map(rows.map(({ eventId, ...totals }) => [eventId, totals]));
}

export async function trainingMinutes(db: DbOrTx, eventId: string) {
  const minutes = sql`extract(epoch from (${trainings.endsAt} - ${trainings.startsAt})) / 60`;
  const [totals] = await db
    .select({
      plannedMinutes: sql`coalesce(sum(${minutes}), 0)`.mapWith(Number),
      completedMinutes:
        sql`coalesce(sum(${minutes}) filter (where ${trainings.status} = 'completed'), 0)`.mapWith(Number),
    })
    .from(trainings)
    .where(and(eq(trainings.eventId, eventId), ne(trainings.status, 'cancelled')));
  return totals!;
}
