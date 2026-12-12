import {
  CATEGORY_LABELS,
  EVENT_ROLE_LABELS,
  EVENT_ROLES,
  HOME_SECTION_LABELS,
  type HOME_SECTIONS,
} from '@gamejam/shared';
import Link from 'next/link';
import type { ReactNode } from 'react';
import type { SiteData } from '@/lib/server-api';
import { SITE_NAME } from '@/lib/site';
import { describeStages, nextMilestone } from '@/lib/stages';
import { formatRange } from '@/lib/time';
import { Countdown } from './countdown';
import { ThemeBox } from './theme-box';

type SectionKey = (typeof HOME_SECTIONS)[number];

/**
 * Üç yerleşim aynı bölümleri farklı ölçüde gösterir. Renkler yalnızca --t-* değişkenlerinden gelir
 * (sayfadaki <style nonce> ya da canlı ön izleme tanımlar); metin rengi her zeminde okunur seçilmiştir.
 */
const LAYOUT = {
  classic: {
    hero: 'py-12 sm:py-16',
    title: 'text-4xl font-bold tracking-tight sm:text-5xl',
    wrap: 'max-w-3xl',
    grid: 'grid',
    section: 'py-8',
    heading: 'text-2xl font-bold',
  },
  poster: {
    hero: 'py-20 sm:py-32',
    title: 'text-5xl font-black tracking-tight sm:text-7xl',
    wrap: 'max-w-4xl',
    grid: 'grid',
    section: 'py-12',
    heading: 'text-3xl font-black sm:text-4xl',
  },
  compact: {
    hero: 'py-6 sm:py-8',
    title: 'text-2xl font-bold sm:text-3xl',
    wrap: 'max-w-5xl',
    grid: 'grid md:grid-cols-2 md:gap-x-10',
    section: 'py-5',
    heading: 'text-xl font-bold',
  },
} as const;

const WIDE: readonly SectionKey[] = ['about', 'schedule', 'faq'];

const link = 'font-semibold underline decoration-2 underline-offset-4';

const ROLE_ORDER = EVENT_ROLES.filter((role) => role !== 'participant');

function Paragraphs({ text }: { text: string }) {
  return (
    <div className="grid max-w-prose gap-3">
      {text
        .split(/\n{2,}/)
        .filter((part) => part.trim())
        .map((part) => (
          <p key={part} className="whitespace-pre-line">
            {part}
          </p>
        ))}
    </div>
  );
}

function aboutDetails(site: SiteData) {
  return [
    site.location && ['Konum', site.location],
    site.quotas.length > 0 && [
      'Kontenjan',
      site.quotas.map((quota) => `${CATEGORY_LABELS[quota.category]}: ${quota.capacity}`).join(' · '),
    ],
  ].filter(Boolean) as [string, string][];
}

function About({ site }: { site: SiteData }) {
  const details = aboutDetails(site);
  return (
    <div className="grid gap-5">
      {site.description && <Paragraphs text={site.description} />}
      {(details.length > 0 || site.contactEmail) && (
        <dl className="grid gap-x-6 gap-y-1 sm:grid-cols-[8rem_1fr]">
          {details.map(([term, value]) => (
            <div key={term} className="contents">
              <dt className="font-semibold">{term}</dt>
              <dd className="mb-2 sm:mb-0">{value}</dd>
            </div>
          ))}
          {site.contactEmail && (
            <div className="contents">
              <dt className="font-semibold">İletişim</dt>
              <dd>
                <a href={`mailto:${site.contactEmail}`} className={`${link} wrap-anywhere`}>
                  {site.contactEmail}
                </a>
              </dd>
            </div>
          )}
        </dl>
      )}
      {site.rules && (
        <div className="grid gap-2">
          <h3 className="text-lg font-bold">Kurallar</h3>
          <Paragraphs text={site.rules} />
        </div>
      )}
    </div>
  );
}

/**
 * Arşivdeki etkinlikte "şu an" ve "bitti" işaretleri gösterilmez: etkinlik artık işlemiyor, yalnızca tarihleri kalır.
 * (Erken arşivlenmiş bir etkinlikte başvuru aşaması hiç "şu an" olmamış ya da bitmemiş olabilir.)
 */
function Schedule({ site }: { site: SiteData }) {
  const rows = describeStages(site.stages, site.now);
  const live = site.status !== 'archived';
  return (
    <ol className="grid gap-3">
      {rows.map((row) => (
        <li
          key={row.stage}
          aria-current={live && row.progress === 'current' ? 'step' : undefined}
          className={`grid gap-0.5 border-l-4 pl-4 sm:grid-cols-[8rem_1fr_auto] sm:items-baseline sm:gap-x-4 ${
            live && row.progress === 'current' ? 'border-(--t-accent)' : 'border-current/25'
          }`}
        >
          <span className="font-semibold">{row.label}</span>
          <span>{formatRange(row.startsAt, row.endsAt)}</span>
          {live && row.progress === 'current' && <span className="font-semibold">Şu an</span>}
          {live && row.progress === 'done' && <span>Bitti</span>}
        </li>
      ))}
    </ol>
  );
}

function peopleGroups(site: SiteData) {
  return ROLE_ORDER.map((role) => ({
    role,
    names: site.people.filter((person) => person.role === role).map((person) => person.name),
  })).filter((group) => group.names.length > 0);
}

function People({ site }: { site: SiteData }) {
  const groups = peopleGroups(site);
  return (
    <dl className="grid gap-4">
      {groups.map((group) => (
        <div key={group.role}>
          <dt className="font-semibold">{EVENT_ROLE_LABELS[group.role]}</dt>
          <dd className="wrap-anywhere">{group.names.join(', ')}</dd>
        </div>
      ))}
    </dl>
  );
}

function Sponsors({ site }: { site: SiteData }) {
  return (
    <ul className="grid gap-2">
      {site.sponsors.map((sponsor, index) => (
        <li key={`${sponsor.name}-${index}`} className="flex flex-wrap items-baseline gap-x-3">
          {sponsor.websiteUrl ? (
            <a href={sponsor.websiteUrl} rel="noopener noreferrer" className={`${link} wrap-anywhere`}>
              {sponsor.name}
            </a>
          ) : (
            <span className="font-semibold wrap-anywhere">{sponsor.name}</span>
          )}
          {sponsor.tier && <span>{sponsor.tier}</span>}
        </li>
      ))}
    </ul>
  );
}

function Faq({ site }: { site: SiteData }) {
  return (
    <div className="grid divide-y divide-current/25 border-y border-current/25">
      {site.faqs.map((item, index) => (
        <details key={`${item.question}-${index}`} className="group py-3">
          <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-4 font-semibold">
            <span>{item.question}</span>
            <span aria-hidden="true" className="text-xl leading-none group-open:hidden">
              +
            </span>
            <span aria-hidden="true" className="hidden text-xl leading-none group-open:inline">
              −
            </span>
          </summary>
          <div className="mt-2">
            <Paragraphs text={item.answer} />
          </div>
        </details>
      ))}
    </div>
  );
}

/**
 * Bölümün gösterilecek içeriği; yoksa null. Boşluk, öğe oluşturulmadan ÖNCE denetlenir: bir bileşenin
 * kendi içinde null döndürmesi yetmez, çünkü bileşen öğesi her zaman doludur ve başlık yine çizilirdi.
 */
function sectionBody(key: SectionKey, site: SiteData): ReactNode {
  switch (key) {
    case 'countdown': {
      // Arşivdeki etkinlik artık işlemiyor: yaklaşan bir aşama yoktur, geri sayım gösterilmez.
      if (site.status === 'archived') return null;
      const milestone = nextMilestone(site.stages, site.now);
      // key hedeftir: yenileme aynı hedefi yeni "şimdi" ile getirirse sayaç kurulu kalır, deneme sınırları sıfırlanmaz.
      return (
        milestone && (
          <Countdown key={milestone.at} label={milestone.label} target={milestone.at} serverNow={site.now} />
        )
      );
    }
    case 'about': {
      const empty = !site.description && !site.rules && !site.contactEmail && aboutDetails(site).length === 0;
      return empty ? null : <About site={site} />;
    }
    case 'schedule':
      return site.stages.length === 0 ? null : <Schedule site={site} />;
    case 'people':
      return peopleGroups(site).length === 0 ? null : <People site={site} />;
    case 'sponsors':
      return site.sponsors.length === 0 ? null : <Sponsors site={site} />;
    case 'faq':
      return site.faqs.length === 0 ? null : <Faq site={site} />;
  }
}

/**
 * Herkese açık etkinlik sayfası ve organizatörün ön izlemesi aynı görünümü kullanır.
 * Boş bölüm herkese açık sayfada hiç görünmez; ön izlemede organizatör neden görünmediğini okur.
 */
export function SiteView({ site, mode = 'public' }: { site: SiteData; mode?: 'public' | 'preview' }) {
  const layout = LAYOUT[site.theme.layout];
  // Başvuru bağlantısı yalnızca başvuru sürerken ve etkinlik yayındayken görünür (saat sunucununkidir).
  // Bu ölçüt API'nin giriş listesiyle (/applicant/open-events) aynıdır; boş e-posta alan adı listesi kısıtlama yok demektir.
  const applying =
    site.status === 'published' &&
    describeStages(site.stages, site.now).some(
      (row) => row.stage === 'application' && row.progress === 'current',
    );
  return (
    <ThemeBox
      id="site-theme"
      tokens={site.theme}
      className={`bg-(--t-bg) text-(--t-on-bg) [font-family:var(--t-font)] ${mode === 'public' ? 'min-h-dvh' : ''}`}
    >
      <header className="bg-(--t-primary) text-(--t-on-primary)">
        <div className={`mx-auto px-5 sm:px-8 ${layout.wrap} ${layout.hero}`}>
          <Link href="/" className="text-[0.9375rem] font-semibold underline underline-offset-4">
            {SITE_NAME}
          </Link>
          <p className="mt-6 font-semibold">
            {site.year}
            {site.status === 'archived' && ' · Arşiv'}
          </p>
          <h1 className={`mt-1 wrap-anywhere ${layout.title}`}>{site.name}</h1>
          {site.location && <p className="mt-2 text-lg wrap-anywhere">{site.location}</p>}
          {applying && (
            <p className="mt-6">
              <Link
                href={`/basvuru?etkinlik=${encodeURIComponent(site.slug)}`}
                className="inline-flex min-h-12 items-center rounded-control bg-(--t-accent) px-6 text-lg font-bold text-(--t-on-accent) underline-offset-4 hover:underline"
              >
                Başvur
              </Link>
            </p>
          )}
          <div aria-hidden="true" className="mt-6 h-1.5 w-20 bg-(--t-accent)" />
        </div>
      </header>

      <main className={`mx-auto px-5 pb-10 sm:px-8 ${layout.wrap} ${layout.grid}`}>
        {site.theme.sections.map((key) => {
          const body = sectionBody(key, site);
          if (!body && mode === 'public') return null;
          return (
            <section
              key={key}
              aria-labelledby={`bolum-${key}`}
              className={`border-b border-current/25 last:border-b-0 ${layout.section} ${
                site.theme.layout === 'compact' && WIDE.includes(key) ? 'md:col-span-2' : ''
              }`}
            >
              <h2 id={`bolum-${key}`} className={`mb-4 ${layout.heading}`}>
                {HOME_SECTION_LABELS[key]}
              </h2>
              {body || (
                <p className="italic">Bu bölümde gösterilecek bir şey yok, bu yüzden sayfada görünmez.</p>
              )}
            </section>
          );
        })}
      </main>
    </ThemeBox>
  );
}
