import { DEFAULT_THEME_TOKENS, EVENT_STAGES, type EventRole, type ThemeTokens } from '@gamejam/shared';
import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { notFound } from '../../common/errors/app-error.js';
import { databaseNow } from '../../common/time.js';
import { DB, type Db } from '../../db/client.js';
import {
  categoryQuotas,
  eventRoles,
  eventSettings,
  events,
  eventStages,
  faqs,
  sponsors,
  themeVersions,
  users,
} from '../../db/schema/index.js';

/** Sayfada görünen ekip rolleri, görünme sırasıyla. Katılımcılar hiçbir koşulda listelenmez. */
const PUBLIC_ROLES = ['organizer', 'instructor', 'assistant', 'jury'] as const satisfies readonly EventRole[];

/**
 * Herkese açık etkinlik sayfasının verisi. Bu cevap internete açıktır; bu yüzden alanlar tek tek seçilir:
 * kimlik, e-posta (kişilerin), sponsor tutarı ve notu, kullanılan kontenjan gibi hiçbir iç alan buraya girmez.
 */
@Injectable()
export class EventSiteService {
  constructor(@Inject(DB) private readonly db: Db) {}

  /** Yalnızca yayındaki ya da arşivdeki etkinlik; taslak "yok" gibi davranır. */
  async getPublic(slug: string) {
    const [event] = await this.db
      .select({ id: events.id })
      .from(events)
      .where(and(eq(events.slug, slug), inArray(events.status, ['published', 'archived'])));
    if (!event) throw notFound('Etkinlik');
    return this.build(event.id);
  }

  /** Taslak dahil: organizatör yayınlamadan önce sayfanın nasıl görüneceğine bakar. */
  async getPreview(eventId: string) {
    return this.build(eventId);
  }

  private async build(eventId: string) {
    const [[event], stages, quotas, faqRows, sponsorRows, people, [settings], now] = await Promise.all([
      this.db
        .select({
          slug: events.slug,
          name: events.name,
          year: events.year,
          status: events.status,
          description: events.description,
          location: events.location,
          contactEmail: events.contactEmail,
          rules: events.rules,
        })
        .from(events)
        .where(eq(events.id, eventId)),
      this.db
        .select({ stage: eventStages.stage, startsAt: eventStages.startsAt, endsAt: eventStages.endsAt })
        .from(eventStages)
        .where(eq(eventStages.eventId, eventId)),
      this.db
        .select({ category: categoryQuotas.category, capacity: categoryQuotas.capacity })
        .from(categoryQuotas)
        .where(eq(categoryQuotas.eventId, eventId))
        .orderBy(asc(categoryQuotas.category)),
      this.db
        .select({ question: faqs.question, answer: faqs.answer })
        .from(faqs)
        .where(eq(faqs.eventId, eventId))
        .orderBy(asc(faqs.position), asc(faqs.id)),
      this.db
        .select({ name: sponsors.name, tier: sponsors.tier, websiteUrl: sponsors.websiteUrl })
        .from(sponsors)
        .where(eq(sponsors.eventId, eventId))
        .orderBy(asc(sponsors.position), asc(sponsors.id)),
      // Yalnızca hesabı etkin olanlar: daveti henüz kabul etmemiş ya da pasif kişinin adı sayfaya çıkmaz.
      this.db
        .select({ name: users.name, role: eventRoles.role })
        .from(eventRoles)
        .innerJoin(users, eq(users.id, eventRoles.userId))
        .where(
          and(
            eq(eventRoles.eventId, eventId),
            inArray(eventRoles.role, [...PUBLIC_ROLES]),
            eq(users.status, 'active'),
          ),
        ),
      this.db
        .select({ activeThemeVersionId: eventSettings.activeThemeVersionId })
        .from(eventSettings)
        .where(eq(eventSettings.eventId, eventId)),
      databaseNow(this.db),
    ]);
    if (!event) throw notFound('Etkinlik');

    const [theme] = settings?.activeThemeVersionId
      ? await this.db
          .select({ tokens: themeVersions.tokens })
          .from(themeVersions)
          .where(and(eq(themeVersions.eventId, eventId), eq(themeVersions.id, settings.activeThemeVersionId)))
      : [];

    const roleOrder = (role: (typeof PUBLIC_ROLES)[number]) => PUBLIC_ROLES.indexOf(role);
    return {
      ...event,
      stages: stages.sort((a, b) => EVENT_STAGES.indexOf(a.stage) - EVENT_STAGES.indexOf(b.stage)),
      quotas,
      faqs: faqRows,
      sponsors: sponsorRows,
      people: people
        .filter((person): person is { name: string; role: (typeof PUBLIC_ROLES)[number] } =>
          (PUBLIC_ROLES as readonly string[]).includes(person.role),
        )
        .sort((a, b) => roleOrder(a.role) - roleOrder(b.role) || a.name.localeCompare(b.name, 'tr')),
      theme: (theme?.tokens ?? DEFAULT_THEME_TOKENS) satisfies ThemeTokens,
      now,
    };
  }
}
