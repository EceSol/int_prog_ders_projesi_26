import {
  type AdminEventsQuery,
  type CreateEventInput,
  DEFAULT_THEME_TOKENS,
  EVENT_STAGES,
  MAX_ORDERED_ITEMS,
  type Page,
  type PageQuery,
} from '@gamejam/shared';
import { Inject, Injectable } from '@nestjs/common';
import { and, asc, count, desc, eq, ilike, inArray } from 'drizzle-orm';
import type { Actor, EventContext } from '../../common/access/access.js';
import { AuditService } from '../../common/audit/audit.service.js';
import { AppError, conflict, invalidState, notFound } from '../../common/errors/app-error.js';
import { isUniqueViolation } from '../../common/errors/pg-error.js';
import { databaseNow } from '../../common/time.js';
import { DB, type Db, type Tx } from '../../db/client.js';
import {
  auditLogs,
  categoryQuotas,
  eventSettings,
  events,
  eventStages,
  faqs,
  sponsors,
  themeVersions,
  users,
} from '../../db/schema/index.js';
import { gameBuildLimit } from '../files/file-rules.js';
import { insertDefaultInputTypes } from '../teams/creative-input-defaults.js';

/** Kopyalanacak etkinlik yoksa yeni etkinliğin başlangıç değerleri; hepsi panelden değiştirilebilir. */
const DEFAULT_QUOTAS = [
  { category: 'programmer', capacity: 16, waitlistCapacity: 8 },
  { category: 'designer', capacity: 8, waitlistCapacity: 4 },
] as const;

/** Etkinliğe özgü olduğu için kopyalanmayan ayarlar: tarihler her yıl yeniden girilir. */
const NOT_COPIED_SETTINGS = [
  'eventId',
  'updatedAt',
  'activeThemeVersionId',
  'selectionResultsAt',
  'lastWaitlistInviteAt',
  'lastResponseAt',
  'creativeInputDeadline',
  'juryResultsAt',
  'votingStartsAt',
  'votingEndsAt',
] as const;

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

  /** Yönetici listesi: taslak, yayın ve arşiv hepsi görünür. */
  async listForAdmin(query: AdminEventsQuery): Promise<Page<unknown>> {
    // % ve _ joker karakterdir; kullanıcının yazdığı metin düz metin olarak aranır.
    const pattern = query.search ? `%${query.search.replace(/[\\%_]/g, '\\$&')}%` : undefined;
    const where = and(
      pattern ? ilike(events.name, pattern) : undefined,
      query.year ? eq(events.year, query.year) : undefined,
      query.status ? eq(events.status, query.status) : undefined,
    );
    const [items, [total]] = await Promise.all([
      this.db
        .select({
          id: events.id,
          slug: events.slug,
          name: events.name,
          year: events.year,
          status: events.status,
          publishedAt: events.publishedAt,
          createdAt: events.createdAt,
        })
        .from(events)
        .where(where)
        .orderBy(desc(events.year), desc(events.createdAt), asc(events.id))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
      this.db.select({ value: count() }).from(events).where(where),
    ]);
    return { items, page: query.page, pageSize: query.pageSize, total: total?.value ?? 0 };
  }

  async create(actor: Actor, input: CreateEventInput): Promise<{ id: string }> {
    const { copyFromEventId, ...values } = input;
    try {
      return await this.db.transaction(async (tx) => {
        if (copyFromEventId) await this.requireEvent(tx, copyFromEventId);
        const [event] = await tx
          .insert(events)
          .values({ ...values, createdBy: actor.userId })
          .returning({ id: events.id });
        if (!event) throw new Error('Etkinlik kaydı dönmedi');
        const source = copyFromEventId ? await this.readSource(tx, copyFromEventId) : undefined;
        // Kopya da ekleme ile aynı sınırda: fazlası sıralanamaz (sıralama isteği en çok MAX_ORDERED_ITEMS kimlik alır).
        if (source && Math.max(source.faqs.length, source.sponsors.length) > MAX_ORDERED_ITEMS) {
          throw invalidState(
            `Kopyalanan etkinlikte ${MAX_ORDERED_ITEMS}'den fazla SSS ya da sponsor var. Başka bir etkinlikten kopyala ya da kopyalamadan oluştur; kaynak arşivde değilse fazlasını orada silebilirsin.`,
          );
        }

        const [theme] = await tx
          .insert(themeVersions)
          .values({
            eventId: event.id,
            version: 1,
            tokens: source?.theme ?? DEFAULT_THEME_TOKENS,
            createdBy: actor.userId,
          })
          .returning({ id: themeVersions.id });
        await tx
          .insert(eventSettings)
          .values({ ...source?.settings, eventId: event.id, activeThemeVersionId: theme?.id });
        await insertDefaultInputTypes(tx, event.id);
        await tx.insert(categoryQuotas).values(
          (source?.quotas.length ? source.quotas : DEFAULT_QUOTAS).map((quota) => ({
            category: quota.category,
            capacity: quota.capacity,
            waitlistCapacity: quota.waitlistCapacity,
            eventId: event.id,
          })),
        );
        if (source?.faqs.length) {
          await tx.insert(faqs).values(source.faqs.map((faq) => ({ ...faq, eventId: event.id })));
        }
        if (source?.sponsors.length) {
          await tx
            .insert(sponsors)
            .values(source.sponsors.map((sponsor) => ({ ...sponsor, eventId: event.id })));
        }
        await this.audit.record(tx, actor, {
          action: 'event.created',
          entityType: 'event',
          entityId: event.id,
          eventId: event.id,
          details: copyFromEventId ? { copiedFrom: copyFromEventId } : {},
        });
        return event;
      });
    } catch (error) {
      if (isUniqueViolation(error, 'events_slug_unique'))
        throw conflict('Bu adres başka bir etkinlikte kullanılıyor.');
      throw error;
    }
  }

  private async requireEvent(tx: Tx, eventId: string) {
    const [source] = await tx.select({ id: events.id }).from(events).where(eq(events.id, eventId));
    if (!source) {
      throw new AppError('VALIDATION_FAILED', 'Kopyalanacak etkinlik bulunamadı.', {
        copyFromEventId: ['Kopyalanacak etkinlik bulunamadı.'],
      });
    }
  }

  /**
   * Önceki etkinlikten alınanlar: ayarlar (tarihler hariç), kontenjan kapasiteleri, geçerli tema, SSS ve sponsorlar.
   * Aşama tarihleri, dosyalar ve kişiler kopyalanmaz. Kopya ayrı satırlardır: yenisini değiştirmek eskisine dokunmaz.
   */
  private async readSource(tx: Tx, eventId: string) {
    const [settings] = await tx.select().from(eventSettings).where(eq(eventSettings.eventId, eventId));
    const [theme] = settings?.activeThemeVersionId
      ? await tx
          .select({ tokens: themeVersions.tokens })
          .from(themeVersions)
          .where(and(eq(themeVersions.eventId, eventId), eq(themeVersions.id, settings.activeThemeVersionId)))
      : [];
    const copied: Partial<typeof eventSettings.$inferSelect> = { ...settings };
    for (const key of NOT_COPIED_SETTINGS) delete copied[key];
    if (settings) copied.maxGameBuildBytes = gameBuildLimit(settings.maxGameBuildBytes);
    return {
      settings: copied,
      theme: theme?.tokens,
      quotas: await tx.select().from(categoryQuotas).where(eq(categoryQuotas.eventId, eventId)),
      faqs: (await tx.select().from(faqs).where(eq(faqs.eventId, eventId)).orderBy(asc(faqs.position))).map(
        ({ question, answer, position }) => ({ question, answer, position }),
      ),
      // Logo dosyası kaynak etkinliğe ait olduğu için taşınmaz; tutar ve not (yalnızca organizatör görür) taşınır.
      sponsors: (
        await tx.select().from(sponsors).where(eq(sponsors.eventId, eventId)).orderBy(asc(sponsors.position))
      ).map(({ name, tier, websiteUrl, supportKind, amountKurus, supportNote, position }) => ({
        name,
        tier,
        websiteUrl,
        supportKind,
        amountKurus,
        supportNote,
        position,
      })),
    };
  }

  async getForPanel(actor: Actor, event: EventContext) {
    const [[row], stages, now] = await Promise.all([
      this.db
        .select({
          id: events.id,
          slug: events.slug,
          name: events.name,
          year: events.year,
          status: events.status,
        })
        .from(events)
        .where(eq(events.id, event.id)),
      this.db
        .select({ stage: eventStages.stage, startsAt: eventStages.startsAt, endsAt: eventStages.endsAt })
        .from(eventStages)
        .where(eq(eventStages.eventId, event.id)),
      databaseNow(this.db),
    ]);
    if (!row) throw notFound('Etkinlik');
    return {
      ...row,
      roles: event.roles,
      isAdmin: actor.isAdmin,
      stages: stages.sort((a, b) => EVENT_STAGES.indexOf(a.stage) - EVENT_STAGES.indexOf(b.stage)),
      now,
    };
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
