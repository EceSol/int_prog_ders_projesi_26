import type { CreateEventInput, Page, PageQuery, ThemeTokens } from '@gamejam/shared';
import { Inject, Injectable } from '@nestjs/common';
import { count, desc, eq, inArray } from 'drizzle-orm';
import type { Actor, EventContext } from '../../common/access/access.js';
import { AuditService } from '../../common/audit/audit.service.js';
import { conflict, notFound } from '../../common/errors/app-error.js';
import { isUniqueViolation } from '../../common/errors/pg-error.js';
import { DB, type Db } from '../../db/client.js';
import {
  auditLogs,
  categoryQuotas,
  events,
  eventSettings,
  themeVersions,
  users,
} from '../../db/schema/index.js';

/** Yeni etkinliğin başlangıç değerleri; hepsi panelden değiştirilebilir. */
const DEFAULT_QUOTAS = [
  { category: 'programmer', capacity: 16, waitlistCapacity: 8 },
  { category: 'designer', capacity: 8, waitlistCapacity: 4 },
] as const;

const DEFAULT_THEME: ThemeTokens = {
  primary: '#2DB6BC',
  accent: '#F28F25',
  background: '#302768',
  font: 'system',
  layout: 'classic',
  sections: ['countdown', 'about', 'schedule', 'people', 'sponsors', 'faq'],
};

@Injectable()
export class EventsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly audit: AuditService,
  ) {}

  /** Ziyaretçinin gördüğü liste: taslaklar hiçbir koşulda dönmez. */
  async listPublic(query: PageQuery): Promise<Page<unknown>> {
    const where = inArray(events.status, ['published', 'archived']);
    const [items, [total]] = await Promise.all([
      this.db
        .select({
          slug: events.slug,
          name: events.name,
          year: events.year,
          description: events.description,
          location: events.location,
          status: events.status,
        })
        .from(events)
        .where(where)
        .orderBy(desc(events.year), desc(events.createdAt))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
      this.db.select({ value: count() }).from(events).where(where),
    ]);
    return { items, page: query.page, pageSize: query.pageSize, total: total?.value ?? 0 };
  }

  async create(actor: Actor, input: CreateEventInput): Promise<{ id: string }> {
    try {
      return await this.db.transaction(async (tx) => {
        const [event] = await tx
          .insert(events)
          .values({ ...input, createdBy: actor.userId })
          .returning({ id: events.id });
        if (!event) throw new Error('Etkinlik kaydı dönmedi');
        const [theme] = await tx
          .insert(themeVersions)
          .values({ eventId: event.id, version: 1, tokens: DEFAULT_THEME, createdBy: actor.userId })
          .returning({ id: themeVersions.id });
        await tx.insert(eventSettings).values({ eventId: event.id, activeThemeVersionId: theme?.id });
        await tx
          .insert(categoryQuotas)
          .values(DEFAULT_QUOTAS.map((quota) => ({ ...quota, eventId: event.id })));
        await this.audit.record(tx, actor, {
          action: 'event.created',
          entityType: 'event',
          entityId: event.id,
          eventId: event.id,
        });
        return event;
      });
    } catch (error) {
      if (isUniqueViolation(error, 'events_slug_unique'))
        throw conflict('Bu adres başka bir etkinlikte kullanılıyor.');
      throw error;
    }
  }

  async getForPanel(actor: Actor, event: EventContext) {
    const [row] = await this.db
      .select({
        id: events.id,
        slug: events.slug,
        name: events.name,
        year: events.year,
        status: events.status,
      })
      .from(events)
      .where(eq(events.id, event.id));
    if (!row) throw notFound('Etkinlik');
    return { ...row, roles: event.roles, isAdmin: actor.isAdmin };
  }

  async listAuditLogs(event: EventContext, query: PageQuery): Promise<Page<unknown>> {
    const where = eq(auditLogs.eventId, event.id);
    const [items, [total]] = await Promise.all([
      this.db
        .select({
          id: auditLogs.id,
          action: auditLogs.action,
          entityType: auditLogs.entityType,
          entityId: auditLogs.entityId,
          reason: auditLogs.reason,
          details: auditLogs.details,
          createdAt: auditLogs.createdAt,
          actorName: users.name,
        })
        .from(auditLogs)
        .leftJoin(users, eq(users.id, auditLogs.actorId))
        .where(where)
        .orderBy(desc(auditLogs.createdAt), desc(auditLogs.id))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
      this.db.select({ value: count() }).from(auditLogs).where(where),
    ]);
    return { items, page: query.page, pageSize: query.pageSize, total: total?.value ?? 0 };
  }
}
