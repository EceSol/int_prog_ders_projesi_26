import { idSchema } from '@gamejam/shared';
import { type CanActivate, type ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { and, eq } from 'drizzle-orm';
import { DB, type Db } from '../../db/client.js';
import { eventRoles, events } from '../../db/schema/index.js';
import { SessionService } from '../../modules/auth/session.service.js';
import { forbidden, invalidState, unauthenticated } from '../errors/app-error.js';
import { ACCESS_RULE, type AccessRequest, type AccessRule, type Actor, type EventContext } from './access.js';

/** Kapı görevlisi: oturum, hesap durumu ve etkinlik rolü her istekte veritabanından okunur. */
@Injectable()
export class AccessGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly sessions: SessionService,
    @Inject(DB) private readonly db: Db,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const rule = this.reflector.getAllAndOverride<AccessRule | undefined>(ACCESS_RULE, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!rule) throw forbidden(); // Kime açık olduğu yazılmamış uç kapalıdır.
    if (rule.kind === 'public') return true;

    const request = context.switchToHttp().getRequest<AccessRequest>();
    const actor = await this.sessions.findActor(request.headers, String(request.id));
    if (!actor) throw unauthenticated();
    request.actor = actor;

    if (rule.kind === 'applicant') return true;
    if (actor.scope !== 'full') throw forbidden(); // Başvuru oturumu yalnızca başvuru uçlarını açar.
    if (rule.kind === 'signed-in') return true;
    if (rule.kind === 'admin') {
      if (!actor.isAdmin) throw forbidden();
      return true;
    }

    const event = await this.loadEvent(actor, request.params.eventId);
    // Etkinlik yoksa da rol yoksa da aynı cevap: dışarıdan hangi etkinliklerin var olduğu anlaşılmaz.
    if (!event) throw forbidden();
    if (!actor.isAdmin && !rule.roles.some((role) => event.roles.includes(role))) throw forbidden();
    if (event.status === 'archived' && request.method !== 'GET' && !rule.allowArchivedWrite) {
      throw invalidState('Arşivlenen etkinlik değiştirilemez.');
    }
    request.eventContext = event;
    return true;
  }

  private async loadEvent(actor: Actor, eventId: unknown): Promise<EventContext | undefined> {
    const id = idSchema.safeParse(eventId);
    if (!id.success) return undefined;
    const rows = await this.db
      .select({ id: events.id, status: events.status, role: eventRoles.role })
      .from(events)
      .leftJoin(eventRoles, and(eq(eventRoles.eventId, events.id), eq(eventRoles.userId, actor.userId)))
      .where(eq(events.id, id.data));
    const [first] = rows;
    if (!first) return undefined;
    return { id: first.id, status: first.status, roles: rows.flatMap((row) => row.role ?? []) };
  }
}
