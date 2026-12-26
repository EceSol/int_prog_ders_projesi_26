import {
  type DevlogInput,
  type PageQuery,
  type TaskInput,
  type UpdateTaskInput,
  WORKSPACE_LIMITS,
} from '@gamejam/shared';
import { Inject, Injectable } from '@nestjs/common';
import { and, asc, count, desc, eq, isNull } from 'drizzle-orm';
import type { Actor, EventContext } from '../../common/access/access.js';
import { invalidState, notFound } from '../../common/errors/app-error.js';
import { DB, type Db, type Tx } from '../../db/client.js';
import { devlogs, participants, teamMembers, teams, teamTasks, users } from '../../db/schema/index.js';
import { lockEventForWrite } from '../events/event-lock.js';
import { loadPeople } from './roster.js';
import { activeWorkspaceMembers, workspaceTeam } from './workspace-scope.js';

@Injectable()
export class WorkspaceEntriesService {
  constructor(@Inject(DB) private readonly db: Db) {}

  async tasks(actor: Actor, event: EventContext) {
    const teamId = await workspaceTeam(this.db, event.id, actor.userId);
    const active = activeWorkspaceMembers(this.db, event.id).as('active_members');
    const [items, members] = await Promise.all([
      this.db
        .select({
          id: teamTasks.id,
          title: teamTasks.title,
          description: teamTasks.description,
          status: teamTasks.status,
          assigneeId: active.id,
          updatedAt: teamTasks.updatedAt,
        })
        .from(teamTasks)
        .leftJoin(active, and(eq(active.id, teamTasks.assigneeId), eq(active.teamId, teamTasks.teamId)))
        .where(and(eq(teamTasks.eventId, event.id), eq(teamTasks.teamId, teamId)))
        .orderBy(asc(teamTasks.position), asc(teamTasks.createdAt), asc(teamTasks.id)),
      this.db.select().from(active).where(eq(active.teamId, teamId)),
    ]);
    const people = await loadPeople(
      this.db,
      event.id,
      members.map((member) => member.participantId),
    );
    return {
      items,
      members: members
        .map((member) => ({
          id: member.id,
          name: people.get(member.participantId)?.fullName ?? 'Bilinmeyen kişi',
        }))
        .sort((a, b) => a.name.localeCompare(b.name, 'tr')),
    };
  }

  async createTask(actor: Actor, event: EventContext, input: TaskInput) {
    return this.db.transaction(async (tx) => {
      await lockEventForWrite(tx, event.id);
      const teamId = await workspaceTeam(tx, event.id, actor.userId, true);
      const [stats] = await tx.select({ total: count() }).from(teamTasks).where(eq(teamTasks.teamId, teamId));
      if ((stats?.total ?? 0) >= WORKSPACE_LIMITS.tasks) {
        throw invalidState(`Bir takıma en fazla ${WORKSPACE_LIMITS.tasks} görev eklenebilir.`);
      }
      await this.checkAssignee(tx, event.id, teamId, input.assigneeId);
      const [row] = await tx
        .insert(teamTasks)
        .values({ ...input, teamId, eventId: event.id, createdBy: actor.userId })
        .returning({ id: teamTasks.id });
      return row;
    });
  }

  async updateTask(actor: Actor, event: EventContext, id: string, input: UpdateTaskInput) {
    await this.db.transaction(async (tx) => {
      await lockEventForWrite(tx, event.id);
      const teamId = await workspaceTeam(tx, event.id, actor.userId, true);
      const scope = and(eq(teamTasks.id, id), eq(teamTasks.teamId, teamId), eq(teamTasks.eventId, event.id));
      const [task] = await tx.select({ id: teamTasks.id }).from(teamTasks).where(scope);
      if (!task) throw notFound('Görev');
      await this.checkAssignee(tx, event.id, teamId, input.assigneeId);
      await tx
        .update(teamTasks)
        .set({ ...input, updatedAt: new Date() })
        .where(scope);
    });
  }

  async deleteTask(actor: Actor, event: EventContext, id: string) {
    await this.db.transaction(async (tx) => {
      await lockEventForWrite(tx, event.id);
      const teamId = await workspaceTeam(tx, event.id, actor.userId, true);
      const [row] = await tx
        .delete(teamTasks)
        .where(and(eq(teamTasks.id, id), eq(teamTasks.teamId, teamId), eq(teamTasks.eventId, event.id)))
        .returning({ id: teamTasks.id });
      if (!row) throw notFound('Görev');
    });
  }

  private async checkAssignee(tx: Tx, eventId: string, teamId: string, id: string | null | undefined) {
    if (!id) return;
    const [member] = await tx
      .select({ id: teamMembers.id })
      .from(teamMembers)
      .innerJoin(participants, eq(participants.id, teamMembers.participantId))
      .where(
        and(
          eq(teamMembers.id, id),
          eq(teamMembers.eventId, eventId),
          eq(teamMembers.teamId, teamId),
          eq(participants.status, 'active'),
          isNull(teamMembers.leftAt),
        ),
      )
      .for('share', { of: participants });
    if (!member) throw notFound('Takım üyesi');
  }

  async logs(actor: Actor, event: EventContext, query: PageQuery, requestedTeam?: string) {
    const teamId = requestedTeam ?? (await workspaceTeam(this.db, event.id, actor.userId));
    const [team] = await this.db
      .select({ name: teams.name })
      .from(teams)
      .where(and(eq(teams.id, teamId), eq(teams.eventId, event.id)));
    if (!team) throw notFound('Takım');

    const scope = and(eq(devlogs.teamId, teamId), eq(devlogs.eventId, event.id));
    const { page, pageSize } = query;
    const [rows, [stats]] = await Promise.all([
      this.db
        .select({
          id: devlogs.id,
          title: devlogs.title,
          body: devlogs.body,
          authorId: devlogs.authorId,
          authorName: users.name,
          createdAt: devlogs.createdAt,
          updatedAt: devlogs.updatedAt,
        })
        .from(devlogs)
        .innerJoin(users, eq(users.id, devlogs.authorId))
        .where(scope)
        .orderBy(desc(devlogs.createdAt), desc(devlogs.id))
        .limit(pageSize)
        .offset((page - 1) * pageSize),
      this.db.select({ total: count() }).from(devlogs).where(scope),
    ]);
    return {
      teamName: team.name,
      items: rows.map(({ authorId, ...row }) => ({
        ...row,
        mine: !requestedTeam && authorId === actor.userId,
      })),
      total: stats?.total ?? 0,
      page,
      pageSize,
    };
  }

  async createLog(actor: Actor, event: EventContext, input: DevlogInput) {
    return this.db.transaction(async (tx) => {
      await lockEventForWrite(tx, event.id);
      const teamId = await workspaceTeam(tx, event.id, actor.userId, true);
      const [stats] = await tx.select({ total: count() }).from(devlogs).where(eq(devlogs.teamId, teamId));
      if ((stats?.total ?? 0) >= WORKSPACE_LIMITS.devlogs) {
        throw invalidState(`Bir takıma en fazla ${WORKSPACE_LIMITS.devlogs} günlük kaydı eklenebilir.`);
      }
      const [row] = await tx
        .insert(devlogs)
        .values({ ...input, teamId, eventId: event.id, authorId: actor.userId })
        .returning({ id: devlogs.id });
      return row;
    });
  }

  async changeLog(actor: Actor, event: EventContext, id: string, input?: DevlogInput) {
    await this.db.transaction(async (tx) => {
      await lockEventForWrite(tx, event.id);
      const teamId = await workspaceTeam(tx, event.id, actor.userId, true);
      const scope = and(
        eq(devlogs.id, id),
        eq(devlogs.eventId, event.id),
        eq(devlogs.teamId, teamId),
        eq(devlogs.authorId, actor.userId),
      );
      const [row] = input
        ? await tx
            .update(devlogs)
            .set({ ...input, updatedAt: new Date() })
            .where(scope)
            .returning({ id: devlogs.id })
        : await tx.delete(devlogs).where(scope).returning({ id: devlogs.id });
      if (!row) throw notFound('Günlük kaydı');
    });
  }
}
