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
import type { PublicNotice } from '@/lib/communication';
import { formatDateTime } from '@/lib/selection';
import { SITE_NAME } from '@/lib/site';
import { describeStages, nextMilestone } from '@/lib/stages';
import { formatRange } from '@/lib/time';
import { Countdown } from './countdown';
import { Run } from './run';
import { ThemeBox } from './theme-box';
import { Icon } from '@/components/sprites';

type SectionKey = (typeof HOME_SECTIONS)[number];

/**
 * Üç yerleşim aynı bölümleri farklı ölçüde gösterir. Renkler yalnızca --t-* değişkenlerinden gelir
 * (sayfadaki <style nonce> ya da canlı ön izleme tanımlar); metin rengi her zeminde okunur seçilmiştir.
 */
const LAYOUT = {
  classic: {
    hero: 'py-12 sm:py-16',
    title: 'text-4xl leading-none sm:text-6xl',
    wrap: 'max-w-5xl',
    grid: 'grid',
    section: 'py-8',
    heading: '[font-family:var(--t-display)] text-2xl',
  },
  poster: {
    hero: 'py-20 sm:py-32',
    title: 'text-5xl leading-[0.95] sm:text-8xl',
    wrap: 'max-w-6xl',
    grid: 'grid',
    section: 'py-12',
    heading: '[font-family:var(--t-display)] text-3xl sm:text-4xl',
  },
  compact: {
    hero: 'py-6 sm:py-8',
    title: 'text-3xl leading-none sm:text-4xl',
    wrap: 'max-w-6xl',
    grid: 'grid md:grid-cols-2 md:gap-x-10',
    section: 'py-5',
    heading: '[font-family:var(--t-display)] text-xl',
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

function Sponsors({ site, imageUrl }: { site: SiteData; imageUrl: (id: string) => string }) {
  return (
    <ul className="grid gap-2">
      {site.sponsors.map((sponsor, index) => {
        const label = sponsor.logoFileId ? (
          <img
            src={imageUrl(sponsor.logoFileId)}
            alt={sponsor.name}
            className="max-h-16 max-w-40 object-contain"
          />
        ) : (
          sponsor.name
        );
        return (
          <li key={`${sponsor.name}-${index}`} className="flex flex-wrap items-baseline gap-x-3">
            {sponsor.websiteUrl ? (
              <a href={sponsor.websiteUrl} rel="noopener noreferrer" className={`${link} wrap-anywhere`}>
                {label}
              </a>
            ) : (
              <span className="font-semibold wrap-anywhere">{label}</span>
            )}
            {sponsor.tier && <span>{sponsor.tier}</span>}
          </li>
        );
      })}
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
function sectionBody(key: SectionKey, site: SiteData, imageUrl: (id: string) => string): ReactNode {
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
      return site.sponsors.length === 0 ? null : <Sponsors site={site} imageUrl={imageUrl} />;
    case 'faq':
      return site.faqs.length === 0 ? null : <Faq site={site} />;
  }
}

/**
 * Herkese açık etkinlik sayfası ve organizatörün ön izlemesi aynı görünümü kullanır.
 * Boş bölüm herkese açık sayfada hiç görünmez; ön izlemede organizatör neden görünmediğini okur.
 */
export function SiteView({
  site,
  mode = 'public',
  notices = [],
  media,
}: {
  site: SiteData;
  mode?: 'public' | 'preview';
  notices?: PublicNotice[];
  media?: ReactNode;
}) {
  const layout = LAYOUT[site.theme.layout];
  const { logoFileId, coverFileId, backgroundFileId } = site.themeImages ?? {};
  const imageUrl = (id: string) =>
    (mode === 'public' ? '/api/public/files/' : '/api/files/') + encodeURIComponent(id);
  // Başvuru bağlantısı yalnızca başvuru sürerken ve etkinlik yayındayken görünür (saat sunucununkidir).
  // Bu ölçüt API'nin giriş listesiyle (/applicant/open-events) aynıdır; boş e-posta alan adı listesi kısıtlama yok demektir.
  const applying =
    site.status === 'published' &&
    describeStages(site.stages, site.now).some(
      (row) => row.stage === 'application' && row.progress === 'current',
    );
  const stageRows = describeStages(site.stages, site.now);
  // Geri sayım bölümü seçiliyse sayaç kahramanın sağ üstüne çıkar; aşağıda ayrıca gösterilmez.
  const heroCountdown = site.theme.sections.includes('countdown')
    ? sectionBody('countdown', site, imageUrl)
    : null;
  return (
    <ThemeBox
      id="site-theme"
      tokens={site.theme}
      className={`bg-(--t-bg) text-(--t-on-bg) [font-family:var(--t-font)] ${mode === 'public' ? 'min-h-dvh' : ''}`}
    >
      {/*
        Koşu kahramanı: etkinliğin zemin renginde seyrek piksel yıldızlar, büyük piksel başlık, sağ üstte skor sayacı,
        altta takvimin ufuk çizgisi. Yazı rengi zeminin okunur rengidir; etkinlik renkleri yalnızca düğmede ve çizimlerde.
      */}
      <header className="stars overflow-x-clip border-b-4 border-(--t-primary) bg-(--t-bg)">
        <div className={`mx-auto px-5 sm:px-8 ${layout.wrap}`}>
          <div className="flex min-h-11 items-center pt-5">
            <Link
              href="/"
              className="font-pixel text-[0.9375rem] tracking-wide underline-offset-4 hover:underline"
            >
              {SITE_NAME}
            </Link>
            {mode === 'public' && (
              <Link
                href={`/etkinlik/${site.slug}/oyunlar`}
                className="ml-auto font-semibold underline underline-offset-4"
              >
                Oyunlar ve sonuçlar
              </Link>
            )}
          </div>
          <div
            className={`grid items-center gap-x-12 gap-y-8 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] ${layout.hero}`}
          >
            <div>
              {logoFileId && (
                <img
                  src={imageUrl(logoFileId)}
                  alt=""
                  className="mb-4 h-20 max-w-full object-contain object-left"
                />
              )}
              <h1 className={`[font-family:var(--t-display)] wrap-anywhere ${layout.title}`}>{site.name}</h1>
              <p className="mt-3 text-lg wrap-anywhere">
                {[site.location, String(site.year), site.status === 'archived' ? 'Arşiv' : null]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
              {applying && (
                <p className="mt-8">
                  <Link
                    href={`/basvuru?etkinlik=${encodeURIComponent(site.slug)}`}
                    className="pixel-block inline-flex min-h-13 items-center gap-3 px-7 font-pixel text-xl tracking-wide text-(--t-on-accent) [--block:var(--t-accent)] focus-visible:outline-offset-[6px] motion-safe:active:translate-y-0.5"
                  >
                    Başvur <Icon name="arrow" />
                  </Link>
                </p>
              )}
            </div>
            {heroCountdown && <div className="self-center">{heroCountdown}</div>}
          </div>
          {coverFileId && (
            <img src={imageUrl(coverFileId)} alt="" className="mb-8 aspect-[3/1] w-full object-cover" />
          )}
          {stageRows.length > 0 && (
            <div className="pb-10">
              <Run rows={stageRows} live={site.status !== 'archived'} tone="theme" />
            </div>
          )}
        </div>
      </header>

      <div className={'relative isolate' + (backgroundFileId ? ' px-3 py-4 sm:px-6 sm:py-8' : '')}>
        {backgroundFileId && (
          <img
            src={imageUrl(backgroundFileId)}
            alt=""
            loading="lazy"
            className="pointer-events-none absolute inset-0 -z-10 size-full object-cover"
          />
        )}
        <main
          className={`mx-auto px-5 pb-10 sm:px-8 ${backgroundFileId ? 'bg-(--t-bg)' : ''} ${layout.wrap} ${layout.grid}`}
        >
          {notices.length > 0 && (
            <section aria-labelledby="duyurular" className={`border-b border-current/25 ${layout.section}`}>
              <h2 id="duyurular" className={layout.heading}>
                Duyurular
              </h2>
              {notices.map((item, i) => (
                <article key={i} className="mt-5 grid gap-2 wrap-anywhere">
                  <time dateTime={item.publishAt}>{formatDateTime(item.publishAt)}</time>
                  <h3 className="text-xl font-bold">{item.title}</h3>
                  <p className="whitespace-pre-wrap">{item.body}</p>
                </article>
              ))}
            </section>
          )}
          {site.theme.sections.map((key) => {
            if (key === 'countdown') return null;
            const body = sectionBody(key, site, imageUrl);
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
          {media && (
            <section
              id="paylasimlar"
              aria-labelledby="paylasim-basligi"
              className={`grid min-w-0 gap-5 ${layout.section} ${site.theme.layout === 'compact' ? 'md:col-span-2' : ''}`}
            >
              <h2 id="paylasim-basligi" className={layout.heading}>
                Paylaşımlar
              </h2>
              {media}
            </section>
          )}
        </main>
      </div>
    </ThemeBox>
  );
}
