import { and, eq, isNull } from 'drizzle-orm';
import { notFound } from '../../common/errors/app-error.js';
import type { DbOrTx } from '../../db/client.js';
import { participants, teamMembers } from '../../db/schema/index.js';

export function activeWorkspaceMembers(db: DbOrTx, eventId: string) {
  return db
    .select({ id: teamMembers.id, teamId: teamMembers.teamId, participantId: teamMembers.participantId })
    .from(teamMembers)
    .innerJoin(participants, eq(participants.id, teamMembers.participantId))
    .where(
      and(eq(teamMembers.eventId, eventId), eq(participants.status, 'active'), isNull(teamMembers.leftAt)),
    );
}

export async function workspaceTeam(db: DbOrTx, eventId: string, userId: string, lock = false) {
  const query = db
    .select({ teamId: teamMembers.teamId })
    .from(teamMembers)
    .innerJoin(participants, eq(participants.id, teamMembers.participantId))
    .where(
      and(
        eq(teamMembers.eventId, eventId),
        eq(participants.userId, userId),
        eq(participants.status, 'active'),
        isNull(teamMembers.leftAt),
      ),
    );
  // Takım taşıma etkinlik kilidini, katılımı sonlandırma katılımcı kilidini alır.
  const [member] = await (lock ? query.for('share', { of: participants }) : query);
  if (!member) throw notFound('Takım');
  return member.teamId;
}
