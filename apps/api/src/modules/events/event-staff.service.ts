import { ASSIGNABLE_EVENT_ROLES, EVENT_ROLE_LABELS, type InviteStaffInput } from '@gamejam/shared';
import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, inArray } from 'drizzle-orm';
import type { Actor, EventContext } from '../../common/access/access.js';
import { AuditService } from '../../common/audit/audit.service.js';
import { conflict, invalidState, notFound } from '../../common/errors/app-error.js';
import { DB, type Db } from '../../db/client.js';
import { eventRoles, organizerTasks, users } from '../../db/schema/index.js';
import { AccountsService } from '../accounts/accounts.service.js';
import { lockEventForWrite } from './event-lock.js';

/** Etkinlik ekibi: organizatör, eğitmen, yardımcı ve jüri rolleri. */
@Injectable()
export class EventStaffService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly audit: AuditService,
    private readonly accounts: AccountsService,
  ) {}

  list(event: EventContext) {
    return this.db
      .select({
        id: eventRoles.id,
        role: eventRoles.role,
        userId: users.id,
        name: users.name,
        email: users.email,
        status: users.status,
        createdAt: eventRoles.createdAt,
      })
      .from(eventRoles)
      .innerJoin(users, eq(users.id, eventRoles.userId))
      .where(and(eq(eventRoles.eventId, event.id), inArray(eventRoles.role, [...ASSIGNABLE_EVENT_ROLES])))
      .orderBy(asc(eventRoles.role), asc(users.name));
  }

  async invite(actor: Actor, event: EventContext, input: InviteStaffInput): Promise<{ id: string }> {
    return this.db.transaction(async (tx) => {
      // Etkinlik kilitli ve arşivlenmediği yeniden denetlenir: arşivlenen etkinliğin ekibi değişmez.
      await lockEventForWrite(tx, event.id);
      const { user } = await this.accounts.findOrCreate(tx, { email: input.email, name: input.name });
      if (user.status === 'disabled') throw invalidState('Bu hesap pasif. Sistem yöneticisine ulaş.');
      const [granted] = await tx
        .insert(eventRoles)
        .values({ eventId: event.id, userId: user.id, role: input.role, grantedBy: actor.userId })
        .onConflictDoNothing()
        .returning({ id: eventRoles.id });
      if (!granted) throw conflict(`Bu kişi zaten ${EVENT_ROLE_LABELS[input.role]} rolünde.`);
      if (user.status === 'pending') await this.accounts.sendActivation(tx, user);
      await this.audit.record(tx, actor, {
        action: 'event_role.granted',
        entityType: 'user',
        entityId: user.id,
        eventId: event.id,
        details: { role: input.role },
      });
      return granted;
    });
  }

  async revoke(actor: Actor, event: EventContext, roleId: string, reason: string) {
    await this.db.transaction(async (tx) => {
      // Etkinlik satırı kilitlenir: iki organizatör aynı anda birbirini çıkarıp etkinliği sahipsiz bırakamaz.
      await lockEventForWrite(tx, event.id);
      const [target] = await tx
        .select()
        .from(eventRoles)
        .where(and(eq(eventRoles.id, roleId), eq(eventRoles.eventId, event.id)));
      if (!target) throw notFound('Rol');
      if (target.role === 'participant') {
        throw invalidState('Katılımcılık buradan değil, katılımcı listesinden sonlandırılır.');
      }
      if (target.role === 'organizer') {
        // Yalnızca hesabı etkin olanlar sayılır: daveti bekleyen biri etkinliği henüz yönetemez.
        const active = await tx
          .select({ roleId: eventRoles.id })
          .from(eventRoles)
          .innerJoin(users, eq(users.id, eventRoles.userId))
          .where(
            and(
              eq(eventRoles.eventId, event.id),
              eq(eventRoles.role, 'organizer'),
              eq(users.status, 'active'),
            ),
          );
        if (active.length === 1 && active[0]?.roleId === roleId) {
          throw invalidState('Etkinliğin son etkin organizatörü çıkarılamaz.');
        }
      }
      if (target.role === 'organizer') {
        await tx
          .update(organizerTasks)
          .set({ assigneeRoleId: null })
          .where(and(eq(organizerTasks.eventId, event.id), eq(organizerTasks.assigneeRoleId, target.id)));
      }
      await tx.delete(eventRoles).where(eq(eventRoles.id, roleId));
      await this.audit.record(tx, actor, {
        action: 'event_role.revoked',
        entityType: 'user',
        entityId: target.userId,
        eventId: event.id,
        reason,
        details: { role: target.role },
      });
    });
  }
}
