import { SUPPORT_STAFF_ROLES, type TicketInput, WORKSPACE_LIMITS } from '@gamejam/shared';
import { Inject, Injectable } from '@nestjs/common';
import { and, count, desc, eq, inArray, or } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { Actor, EventContext } from '../../common/access/access.js';
import { conflict, forbidden, invalidState, notFound } from '../../common/errors/app-error.js';
import { DB, type Db, type Tx } from '../../db/client.js';
import { eventRoles, notifications, supportTickets, teams, users } from '../../db/schema/index.js';
import { lockEventForWrite } from '../events/event-lock.js';
import { workspaceTeam } from './workspace-scope.js';

@Injectable()
export class SupportTicketsService {
  constructor(@Inject(DB) private readonly db: Db) {}

  async list(actor: Actor, event: EventContext, staff: boolean) {
    const teamId = staff ? undefined : await workspaceTeam(this.db, event.id, actor.userId);
    const assignee = alias(users, 'ticket_assignee');
    const rows = await this.db
      .select({
        id: supportTickets.id,
        subject: supportTickets.subject,
        body: supportTickets.body,
        status: supportTickets.status,
        creatorId: supportTickets.createdBy,
        creatorName: users.name,
        assigneeId: supportTickets.assigneeId,
        assigneeName: assignee.name,
        resolution: supportTickets.resolution,
        resolvedAt: supportTickets.resolvedAt,
        createdAt: supportTickets.createdAt,
        teamName: teams.name,
      })
      .from(supportTickets)
      .innerJoin(teams, eq(teams.id, supportTickets.teamId))
      .innerJoin(users, eq(users.id, supportTickets.createdBy))
      .leftJoin(assignee, eq(assignee.id, supportTickets.assigneeId))
      .where(
        and(eq(supportTickets.eventId, event.id), teamId ? eq(supportTickets.teamId, teamId) : undefined),
      )
      .orderBy(desc(supportTickets.createdAt), desc(supportTickets.id));
    const canTakeOver = staff && (actor.isAdmin || event.roles.includes('organizer'));
    return rows.map(({ creatorId, assigneeId, ...row }) => ({
      ...row,
      mine: creatorId === actor.userId,
      assigneeId: staff ? assigneeId : null,
      canClaim:
        staff && row.status !== 'resolved' && (!assigneeId || (assigneeId !== actor.userId && canTakeOver)),
      canResolve: staff && row.status === 'in_progress' && assigneeId === actor.userId,
    }));
  }

  async create(actor: Actor, event: EventContext, input: TicketInput) {
    return this.db.transaction(async (tx) => {
      await lockEventForWrite(tx, event.id);
      const teamId = await workspaceTeam(tx, event.id, actor.userId, true);
      const [stats] = await tx
        .select({ total: count() })
        .from(supportTickets)
        .where(eq(supportTickets.teamId, teamId));
      if ((stats?.total ?? 0) >= WORKSPACE_LIMITS.tickets) {
        throw invalidState(`Bir takım en fazla ${WORKSPACE_LIMITS.tickets} destek talebi açabilir.`);
      }
      const [ticket] = await tx
        .insert(supportTickets)
        .values({ ...input, eventId: event.id, teamId, createdBy: actor.userId })
        .returning({ id: supportTickets.id });
      if (!ticket) throw new Error('Destek talebi kaydı dönmedi');

      const recipients = await tx
        .selectDistinct({ id: users.id })
        .from(users)
        .leftJoin(eventRoles, and(eq(eventRoles.userId, users.id), eq(eventRoles.eventId, event.id)))
        .where(
          and(
            eq(users.status, 'active'),
            or(eq(users.isAdmin, true), inArray(eventRoles.role, SUPPORT_STAFF_ROLES)),
          ),
        );
      if (recipients.length > 0) {
        await tx.insert(notifications).values(
          recipients.map(({ id }) => ({
            userId: id,
            eventId: event.id,
            dedupeKey: `support-opened:${ticket.id}`,
            title: 'Yeni destek talebi',
            link: `/panel/${event.id}/destek#talep-${ticket.id}`,
          })),
        );
      }
      return ticket;
    });
  }

  async withdraw(actor: Actor, event: EventContext, id: string) {
    await this.db.transaction(async (tx) => {
      await lockEventForWrite(tx, event.id);
      const teamId = await workspaceTeam(tx, event.id, actor.userId, true);
      const scope = and(
        eq(supportTickets.id, id),
        eq(supportTickets.eventId, event.id),
        eq(supportTickets.teamId, teamId),
        eq(supportTickets.createdBy, actor.userId),
      );
      const [ticket] = await tx.select({ status: supportTickets.status }).from(supportTickets).where(scope);
      if (!ticket) throw notFound('Destek talebi');
      if (ticket.status === 'resolved') throw invalidState('Çözülmüş talep geri çekilemez.');
      await tx.delete(supportTickets).where(scope);
      await tx
        .delete(notifications)
        .where(and(eq(notifications.eventId, event.id), eq(notifications.dedupeKey, `support-opened:${id}`)));
    });
  }

  async claim(actor: Actor, event: EventContext, id: string, expectedAssigneeId: string | null) {
    await this.db.transaction(async (tx) => {
      await lockEventForWrite(tx, event.id);
      const canTakeOver = await this.staffCanTakeOver(tx, actor, event.id);
      const ticket = await this.loadTicket(tx, event.id, id);
      if (ticket.status === 'resolved') throw invalidState('Bu talep zaten çözüldü.');
      // Üstlenme ve devralma ekranda görülen son kişiye göre yapılır.
      if (ticket.assigneeId !== expectedAssigneeId) {
        throw conflict('Talebi üstlenen kişi değişti. Sayfayı yenileyip yeniden dene.');
      }
      if (ticket.assigneeId && ticket.assigneeId !== actor.userId && !canTakeOver) {
        throw conflict('Bu talebi başka bir görevli üstlendi.');
      }
      await tx
        .update(supportTickets)
        .set({ assigneeId: actor.userId, status: 'in_progress' })
        .where(and(eq(supportTickets.id, id), eq(supportTickets.eventId, event.id)));
    });
  }

  async resolve(actor: Actor, event: EventContext, id: string, resolution: string) {
    await this.db.transaction(async (tx) => {
      await lockEventForWrite(tx, event.id);
      await this.staffCanTakeOver(tx, actor, event.id);
      const ticket = await this.loadTicket(tx, event.id, id);
      if (ticket.status === 'resolved') throw invalidState('Bu talep zaten çözüldü.');
      if (ticket.assigneeId !== actor.userId) throw conflict('Cevaplamak için önce talebi üstlen.');
      await tx
        .update(supportTickets)
        .set({ resolution, resolvedAt: new Date(), status: 'resolved' })
        .where(and(eq(supportTickets.id, id), eq(supportTickets.eventId, event.id)));
      await tx.insert(notifications).values({
        userId: ticket.createdBy,
        eventId: event.id,
        dedupeKey: `support-resolved:${id}`,
        title: 'Destek talebin çözüldü',
        link: `/panel/${event.id}/takimim/destek#talep-${id}`,
      });
    });
  }

  private async staffCanTakeOver(tx: Tx, actor: Actor, eventId: string) {
    if (actor.isAdmin) return true;
    const roles = await tx
      .select({ role: eventRoles.role })
      .from(eventRoles)
      .where(
        and(
          eq(eventRoles.eventId, eventId),
          eq(eventRoles.userId, actor.userId),
          inArray(eventRoles.role, SUPPORT_STAFF_ROLES),
        ),
      );
    if (roles.length === 0) throw forbidden();
    return roles.some(({ role }) => role === 'organizer');
  }

  private async loadTicket(tx: Tx, eventId: string, id: string) {
    const [ticket] = await tx
      .select()
      .from(supportTickets)
      .where(and(eq(supportTickets.id, id), eq(supportTickets.eventId, eventId)));
    if (!ticket) throw notFound('Destek talebi');
    return ticket;
  }
}
