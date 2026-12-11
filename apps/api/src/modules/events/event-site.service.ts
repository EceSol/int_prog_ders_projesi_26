import { DEFAULT_THEME_TOKENS, EVENT_STAGES, type EventRole, type ThemeTokens } from '@gamejam/shared';
import { Inject, Injectable } from '@nestjs/common';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { notFound } from '../../common/errors/app-error.js';
import { databaseNow } from '../../common/time.js';
import { DB, type Db, type DbOrTx } from '../../db/client.js';
import {
  categoryQuotas,
  eventArchives,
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

  /**
   * Yalnızca yayındaki ya da arşivdeki etkinlik; taslak "yok" gibi davranır.
   * Arşivdeki etkinlik, arşivlenirken saklanan anlık görüntüden sunulur: sonradan değişen
   * hesap adları ya da kayıtlar tarihi sayfayı değiştirmez.
   */
  async getPublic(slug: string) {
    const [event] = await this.db
      .select({ id: events.id, status: events.status })
      .from(events)
      .where(and(eq(events.slug, slug), inArray(events.status, ['published', 'archived'])));
    if (!event) throw notFound('Etkinlik');
    if (event.status === 'archived') {
      const [archive] = await this.db
        .select({ snapshot: eventArchives.snapshot })
        .from(eventArchives)
        .where(eq(eventArchives.eventId, event.id))
        .orderBy(desc(eventArchives.version))
        .limit(1);
      // Anlık görüntü yoksa (arşivleme kaydı bu özellikten önce açılmışsa) sayfa canlı veriden kurulur.
      if (archive) return { ...(archive.snapshot as PublicEventPage), now: await databaseNow(this.db) };
    }
    return { ...(await this.buildPage(this.db, event.id)), now: await databaseNow(this.db) };
  }

  /** Taslak dahil: organizatör yayınlamadan önce sayfanın nasıl görüneceğine bakar. Her zaman canlı veri. */
  async getPreview(eventId: string) {
    return { ...(await this.buildPage(this.db, eventId)), now: await databaseNow(this.db) };
  }

  /**
   * Sayfanın herkese açık verisi, "şimdi" olmadan. Hem canlı sayfa hem arşiv anlık görüntüsü bundan üretilir.
   * Tarihler metin olarak (ISO) döner: anlık görüntü JSON olarak saklanır, cevap da JSON'dur; ikisi aynı biçimde kalır.
   */
  async buildPage(executor: DbOrTx, eventId: string) {
    // Sorgular sırayla çalışır: açık bir transaction tek bağlantıdır ve aynı bağlantıda iç içe sorgu
    // göndermek pg'nin gelecek sürümünde kaldırılacak bir davranıştır (arşivleme bu işlevi transaction içinde çağırır).
    const [event] = await executor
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
      .where(eq(events.id, eventId));
    if (!event) throw notFound('Etkinlik');
    const stages = await executor
      .select({ stage: eventStages.stage, startsAt: eventStages.startsAt, endsAt: eventStages.endsAt })
      .from(eventStages)
      .where(eq(eventStages.eventId, eventId));
    const quotas = await executor
      .select({ category: categoryQuotas.category, capacity: categoryQuotas.capacity })
      .from(categoryQuotas)
      .where(eq(categoryQuotas.eventId, eventId))
      .orderBy(asc(categoryQuotas.category));
    const faqRows = await executor
      .select({ question: faqs.question, answer: faqs.answer })
      .from(faqs)
      .where(eq(faqs.eventId, eventId))
      .orderBy(asc(faqs.position), asc(faqs.id));
    const sponsorRows = await executor
      .select({ name: sponsors.name, tier: sponsors.tier, websiteUrl: sponsors.websiteUrl })
      .from(sponsors)
      .where(eq(sponsors.eventId, eventId))
      .orderBy(asc(sponsors.position), asc(sponsors.id));
    // Yalnızca hesabı etkin olanlar: daveti henüz kabul etmemiş ya da pasif kişinin adı sayfaya çıkmaz.
    const people = await executor
      .select({ name: users.name, role: eventRoles.role })
      .from(eventRoles)
      .innerJoin(users, eq(users.id, eventRoles.userId))
      .where(
        and(
          eq(eventRoles.eventId, eventId),
          inArray(eventRoles.role, [...PUBLIC_ROLES]),
          eq(users.status, 'active'),
        ),
      );
    const [settings] = await executor
      .select({ activeThemeVersionId: eventSettings.activeThemeVersionId })
      .from(eventSettings)
      .where(eq(eventSettings.eventId, eventId));

    const [theme] = settings?.activeThemeVersionId
      ? await executor
          .select({ tokens: themeVersions.tokens })
          .from(themeVersions)
          .where(and(eq(themeVersions.eventId, eventId), eq(themeVersions.id, settings.activeThemeVersionId)))
      : [];

    const roleOrder = (role: (typeof PUBLIC_ROLES)[number]) => PUBLIC_ROLES.indexOf(role);
    return {
      ...event,
      stages: stages
        .sort((a, b) => EVENT_STAGES.indexOf(a.stage) - EVENT_STAGES.indexOf(b.stage))
        .map(({ stage, startsAt, endsAt }) => ({
          stage,
          startsAt: startsAt.toISOString(),
          endsAt: endsAt.toISOString(),
        })),
      quotas,
      faqs: faqRows,
      sponsors: sponsorRows,
      people: people
        .filter((person): person is { name: string; role: (typeof PUBLIC_ROLES)[number] } =>
          (PUBLIC_ROLES as readonly string[]).includes(person.role),
        )
        .sort((a, b) => roleOrder(a.role) - roleOrder(b.role) || a.name.localeCompare(b.name, 'tr')),
      theme: (theme?.tokens ?? DEFAULT_THEME_TOKENS) satisfies ThemeTokens,
    };
  }
}

/** Herkese açık sayfanın verisi (şimdiki zaman hariç). */
export type PublicEventPage = Awaited<ReturnType<EventSiteService['buildPage']>>;
