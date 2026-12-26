import { DEFAULT_THEME_TOKENS, EVENT_STAGES, type EventRole, type ThemeTokens } from '@gamejam/shared';
import { Inject, Injectable } from '@nestjs/common';
import { and, asc, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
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
  files,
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
   * Arşivdeki etkinlik, arşivlenirken saklanan anlık görüntüden sunulur: sonradan değişen kayıtlar tarihi sayfayı
   * değiştirmez. Görüntüde kişi adı yoktur (kişisel veri değişmez kayda girmez); ekip listesi her istekte canlı
   * okunur, pasifleştirilen hesabın adı arşiv sayfasından da kalkar.
   * Okumalar tek bir anlık görüntüde (REPEATABLE READ) yapılır: arşivleme okumanın ortasında biterse cevap yarı
   * canlı yarı arşiv olmaz.
   */
  async getPublic(slug: string) {
    return this.db.transaction(
      async (tx) => {
        const event = await this.findPublic(tx, slug);
        const archived = event.status === 'archived' ? await this.archiveSnapshot(tx, event.id) : undefined;
        // Anlık görüntü yoksa (arşivleme kaydı bu özellikten önce açılmışsa) sayfa canlı veriden kurulur.
        const page = archived
          ? {
              ...archived,
              themeImages: archived.themeImages ?? (await this.loadThemeVersion(tx, event.id)).images,
              people: await this.loadPeople(tx, event.id),
            }
          : await this.buildPage(tx, event.id);
        return { ...page, now: await databaseNow(tx) };
      },
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    );
  }

  /**
   * Yalnızca tema: etkinlik sayfasının stil dosyası bunu ister, bütün sayfayı yeniden kurmaz.
   * Arşivdeki etkinlikte tema da anlık görüntüden gelir.
   */
  async getPublicTheme(slug: string): Promise<ThemeTokens> {
    return this.db.transaction(
      async (tx) => {
        const event = await this.findPublic(tx, slug);
        if (event.status === 'archived') {
          // Görüntünün yalnızca tema alanı okunur; uzun SSS ve kurallar taşınmaz.
          const [archive] = await tx
            .select({ theme: sql<ThemeTokens | null>`${eventArchives.snapshot} -> 'theme'` })
            .from(eventArchives)
            .where(eq(eventArchives.eventId, event.id))
            .orderBy(desc(eventArchives.version))
            .limit(1);
          if (archive?.theme) return archive.theme;
        }
        return (await this.loadThemeVersion(tx, event.id)).tokens;
      },
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    );
  }

  private async findPublic(executor: DbOrTx, slug: string) {
    const [event] = await executor
      .select({ id: events.id, status: events.status })
      .from(events)
      .where(and(eq(events.slug, slug), inArray(events.status, ['published', 'archived'])));
    if (!event) throw notFound('Etkinlik');
    return event;
  }

  private async archiveSnapshot(executor: DbOrTx, eventId: string) {
    const [archive] = await executor
      .select({ snapshot: eventArchives.snapshot })
      .from(eventArchives)
      .where(eq(eventArchives.eventId, eventId))
      .orderBy(desc(eventArchives.version))
      .limit(1);
    return archive?.snapshot as ArchivedEventPage | undefined;
  }

  /** Arşivde saklanan görüntü: sayfanın kendisi, kişi listesi hariç. */
  async buildArchiveSnapshot(executor: DbOrTx, eventId: string): Promise<ArchivedEventPage> {
    const page: Partial<PublicEventPage> = await this.buildPage(executor, eventId);
    delete page.people;
    return page as ArchivedEventPage;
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
      .select({
        name: sponsors.name,
        tier: sponsors.tier,
        websiteUrl: sponsors.websiteUrl,
        logoFileId: files.id,
      })
      .from(sponsors)
      .leftJoin(
        files,
        and(
          eq(files.id, sponsors.logoFileId),
          eq(files.eventId, sponsors.eventId),
          eq(files.purpose, 'sponsor_logo'),
          eq(files.area, 'public'),
          eq(files.status, 'clean'),
          isNull(files.deletedAt),
        ),
      )
      .where(eq(sponsors.eventId, eventId))
      .orderBy(asc(sponsors.position), asc(sponsors.id));
    const people = await this.loadPeople(executor, eventId);
    const { tokens: theme, images: themeImages } = await this.loadThemeVersion(executor, eventId);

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
      people,
      theme,
      themeImages,
    };
  }

  /** Yalnızca hesabı etkin olanlar: daveti henüz kabul etmemiş ya da pasif kişinin adı sayfaya çıkmaz. */
  private async loadPeople(executor: DbOrTx, eventId: string) {
    const rows = await executor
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
    const roleOrder = (role: (typeof PUBLIC_ROLES)[number]) => PUBLIC_ROLES.indexOf(role);
    return rows
      .filter((person): person is { name: string; role: (typeof PUBLIC_ROLES)[number] } =>
        (PUBLIC_ROLES as readonly string[]).includes(person.role),
      )
      .sort((a, b) => roleOrder(a.role) - roleOrder(b.role) || a.name.localeCompare(b.name, 'tr'));
  }

  private async loadThemeVersion(executor: DbOrTx, eventId: string) {
    const [settings] = await executor
      .select({ activeThemeVersionId: eventSettings.activeThemeVersionId })
      .from(eventSettings)
      .where(eq(eventSettings.eventId, eventId));
    const [theme] = settings?.activeThemeVersionId
      ? await executor
          .select({
            tokens: themeVersions.tokens,
            logoFileId: themeVersions.logoFileId,
            coverFileId: themeVersions.coverFileId,
            backgroundFileId: themeVersions.backgroundFileId,
          })
          .from(themeVersions)
          .where(and(eq(themeVersions.eventId, eventId), eq(themeVersions.id, settings.activeThemeVersionId)))
      : [];
    const ids = [theme?.logoFileId, theme?.coverFileId, theme?.backgroundFileId].filter((id): id is string =>
      Boolean(id),
    );
    const clean = ids.length
      ? await executor
          .select({ id: files.id })
          .from(files)
          .where(
            and(
              inArray(files.id, ids),
              eq(files.eventId, eventId),
              eq(files.purpose, 'theme_image'),
              eq(files.status, 'clean'),
              isNull(files.deletedAt),
            ),
          )
      : [];
    const usable = new Set(clean.map(({ id }) => id));
    const image = (id?: string | null) => (id && usable.has(id) ? id : null);
    return {
      tokens: (theme?.tokens as ThemeTokens | undefined) ?? DEFAULT_THEME_TOKENS,
      images: {
        logoFileId: image(theme?.logoFileId),
        coverFileId: image(theme?.coverFileId),
        backgroundFileId: image(theme?.backgroundFileId),
      },
    };
  }
}

/** Herkese açık sayfanın verisi (şimdiki zaman hariç). */
export type PublicEventPage = Awaited<ReturnType<EventSiteService['buildPage']>>;

/** Arşivde saklanan görüntü: kişi adları değişmez kayda girmez, arşiv sayfasında canlı okunur. */
export type ArchivedEventPage = Omit<PublicEventPage, 'people'>;
