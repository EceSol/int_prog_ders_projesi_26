import { CATEGORY_LABELS, type EventStage } from '@gamejam/shared';
import Link from 'next/link';
import { Wordmark } from '@/components/brand';
import { Countdown } from '@/components/countdown';
import { DinoGame } from '@/components/dino-game';
import { Run } from '@/components/run';
import { Icon } from '@/components/sprites';
import { Button, buttonClass, Field, Select, textLink } from '@/components/ui';
import { getPublicSite, listPublicEvents } from '@/lib/server-api';
import { describeStages, nextMilestone, type StageRow } from '@/lib/stages';

/** Her aşamada katılımcının ne yaptığı: ana sayfadaki aşama kartlarının açıklaması. */
const STAGE_COPY: Record<EventStage, string> = {
  application: 'Formu doldur, transkriptini yükle. Programcı ve tasarımcı kontenjanları ayrı.',
  training: 'Kamp eğitimleri. Katılımın QR kodlu yoklamayla kaydedilir.',
  jam: 'Takımınla oyununu geliştir, süre bitmeden yükle.',
  results: 'Oyunlar değerlendirilir ve etkinliğin oyun galerisinde yayımlanır.',
};

const STATUS: Record<StageRow['progress'], string> = { done: 'Bitti', current: 'Şu an', upcoming: 'Sırada' };

const SHORT = new Intl.DateTimeFormat('tr-TR', {
  timeZone: 'Europe/Istanbul',
  day: 'numeric',
  month: 'long',
});

/**
 * Ana sayfa: yayındaki ilk etkinlik koşunun kendisidir. Gece göğünde solda başlık ve ana düğme, sağda sıradaki tarihe
 * kalan süre; altta takvimin ufuk çizgisi ve oynanabilir dinozor. Altında aşamalar, kontenjan ve bütün etkinlikler.
 */
export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const raw = await searchParams;
  const search = typeof raw.ara === 'string' ? raw.ara.trim().slice(0, 100) : '';
  const year = typeof raw.yil === 'string' ? raw.yil : '';
  const { items } = await listPublicEvents();
  const years = [...new Set(items.map((event) => event.year))].sort((a, b) => b - a);
  const needle = search.toLocaleLowerCase('tr');
  const shown = items.filter(
    (event) =>
      (!year || String(event.year) === year) &&
      [event.name, event.location, event.description].some((text) =>
        text?.toLocaleLowerCase('tr').includes(needle),
      ),
  );
  const featured = items.find((event) => event.status === 'published');
  const site = featured ? await getPublicSite(featured.slug) : null;
  const rows = site ? describeStages(site.stages, site.now) : [];
  const milestone = site ? nextMilestone(site.stages, site.now) : null;
  const application = rows.find((row) => row.stage === 'application');
  // Başvuru bağlantısı yalnızca başvuru sürerken görünür (etkinlik sayfasındaki ölçütle aynı).
  const applying = application?.progress === 'current';
  const resultsOpen = rows.some((row) => row.stage === 'results' && row.progress !== 'upcoming');
  const currentIndex = rows.findIndex((row) => row.progress === 'current');
  const nextIndex = rows.findIndex((row) => row.progress === 'upcoming');
  const dinoColumn = currentIndex >= 0 ? currentIndex : nextIndex > 0 ? nextIndex - 0.3 : 0;
  const slug = site ? encodeURIComponent(site.slug) : '';
  const seats = site?.quotas.reduce((sum, quota) => sum + quota.capacity, 0) ?? 0;

  return (
    <>
      <div className="sky overflow-x-clip">
        <header className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 pt-5 sm:px-8">
          <Link href="/" className="min-h-11 content-center outline-offset-4">
            <Wordmark className="max-sm:text-sm" />
          </Link>
          <Link href="/giris" className={`${buttonClass('onNight')} shrink-0 max-sm:px-3`}>
            Giriş yap
          </Link>
        </header>

        <div className="mx-auto grid max-w-6xl items-center gap-x-14 gap-y-10 px-5 pt-8 sm:px-8 sm:pt-16 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
          <div>
            <h1 className="font-pixel text-[2.75rem] leading-[0.95] sm:text-7xl">
              Oyun Geliştirme Kampı ve Game Jam
            </h1>
            <p className="mt-6 max-w-xl text-lg text-snow/85">
              Balıkesir Üniversitesi ve Teknokent’in kampında oyun geliştirmeyi öğren, takımını kur, Game
              Jam’de oyununu teslim et. Başvurudan sonuca her adım burada.
            </p>
            {site && (
              <div className="mt-9 flex flex-wrap items-center gap-x-5 gap-y-4">
                {applying ? (
                  <Link
                    href={`/basvuru?etkinlik=${slug}`}
                    className="pixel-block inline-flex min-h-13 items-center justify-center gap-3 px-7 font-pixel text-xl tracking-wide text-night transition-[translate] duration-150 ease-calm [--block:var(--turquoise)] hover:[--block:#74dade] focus-visible:outline-offset-[6px] motion-safe:active:translate-y-0.5"
                  >
                    Başvur <Icon name="arrow" />
                  </Link>
                ) : (
                  resultsOpen && (
                    <Link href={`/etkinlik/${slug}/oyunlar`} className={buttonClass('onNight')}>
                      Oyunları gör
                    </Link>
                  )
                )}
                <Link href={`/etkinlik/${slug}`} className={buttonClass('onNight')}>
                  Etkinlik sayfası
                </Link>
              </div>
            )}
          </div>
          {milestone && site && (
            <div className="text-snow">
              <Countdown
                key={milestone.at}
                label={milestone.label}
                target={milestone.at}
                serverNow={site.now}
                from={applying ? application?.startsAt : undefined}
              />
            </div>
          )}
        </div>

        {site && rows.length > 0 ? (
          <section
            aria-label={`${site.name} takvimi`}
            className="mx-auto mt-8 max-w-6xl px-5 pb-12 sm:px-8 lg:mt-14"
          >
            <DinoGame dinoColumn={dinoColumn} columns={rows.length}>
              <Run rows={rows} live={site.status !== 'archived'} tone="sky" toy={false} />
            </DinoGame>
          </section>
        ) : (
          <div className="mx-auto mt-16 max-w-6xl px-5 pb-12 sm:px-8">
            <div className="horizon ground-pebbles h-6 bg-bottom" />
          </div>
        )}
      </div>

      <main className="mx-auto grid max-w-6xl gap-16 px-5 py-14 sm:px-8">
        {site && rows.length > 0 && (
          <section aria-labelledby="asamalar">
            <h2 id="asamalar" className="font-pixel text-3xl">
              Kamp nasıl ilerliyor?
            </h2>
            <ol className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {rows.map((row, index) => (
                <li
                  key={row.stage}
                  aria-current={row.progress === 'current' ? 'step' : undefined}
                  className={`pixel-frame grid content-start gap-2 bg-surface p-5 transition-transform duration-300 ease-calm motion-safe:hover:-translate-y-1 ${
                    row.progress === 'current' ? '[--frame:var(--action)]' : '[--frame:var(--line)]'
                  }`}
                >
                  <p className="flex items-center justify-between gap-3 font-pixel text-sm tracking-wider uppercase">
                    <span className="text-ink-soft">{String(index + 1).padStart(2, '0')}</span>
                    <span
                      className={
                        row.progress === 'current'
                          ? 'bg-action px-2 py-0.5 text-on-action'
                          : row.progress === 'done'
                            ? 'text-done'
                            : 'text-ink-soft'
                      }
                    >
                      {STATUS[row.progress]}
                    </span>
                  </p>
                  <h3 className="font-pixel text-2xl">{row.label}</h3>
                  <p className="text-sm text-ink-soft">
                    <time dateTime={row.startsAt}>{SHORT.format(new Date(row.startsAt))}</time> –{' '}
                    <time dateTime={row.endsAt}>{SHORT.format(new Date(row.endsAt))}</time>
                  </p>
                  <p>{STAGE_COPY[row.stage]}</p>
                </li>
              ))}
            </ol>
          </section>
        )}

        {site && seats > 0 && (
          <section
            aria-labelledby="kontenjan"
            className="grid gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:items-center"
          >
            <div>
              <h2 id="kontenjan" className="font-pixel text-3xl">
                {seats} kişilik kamp
              </h2>
              <p className="mt-3 max-w-md text-ink-soft">
                Her kare bir koltuk. Başvurular kategorisine göre ayrı değerlendirilir; yer açılırsa yedek
                listeden davet gider.
              </p>
            </div>
            <ul className="grid gap-4">
              {site.quotas.map((quota, index) => (
                <li key={quota.category} className="grid gap-2">
                  <p className="font-pixel tracking-wide">
                    {CATEGORY_LABELS[quota.category]} · {quota.capacity}
                  </p>
                  <div aria-hidden="true" className="flex flex-wrap gap-1.5">
                    {Array.from({ length: quota.capacity }, (_, seat) => (
                      <span
                        key={seat}
                        className={`size-5 sm:size-6 ${index % 2 === 0 ? 'bg-action' : 'bg-done'}`}
                      />
                    ))}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section aria-labelledby="etkinlikler">
          <h2 id="etkinlikler" className="font-pixel text-3xl">
            Etkinlikler
          </h2>
          <p className="mt-3">
            <Link href="/arsiv" className={textLink}>
              Paylaşım arşivi
            </Link>
          </p>
          {items.length === 0 ? (
            <p className="mt-4">Şu an yayında bir etkinlik yok.</p>
          ) : (
            <form
              method="get"
              action="/#etkinlikler"
              className="mt-6 grid max-w-3xl items-end gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,12rem)_auto]"
            >
              <Field name="ara" label="Etkinlik ara" type="search" maxLength={100} defaultValue={search} />
              <Select
                name="yil"
                label="Yıl"
                placeholder="Tüm yıllar"
                defaultValue={year}
                options={years.map((value) => ({ value: String(value), label: String(value) }))}
              />
              <Button variant="quiet" className="justify-self-start">
                Süz
              </Button>
            </form>
          )}
          {items.length > 0 && shown.length === 0 && (
            <p className="mt-6">
              Aramana uyan etkinlik yok.{' '}
              <Link href="/#etkinlikler" className={textLink}>
                Süzgeci temizle
              </Link>
            </p>
          )}
          {shown.length > 0 && (
            <ul className="mt-6 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
              {shown.map((event) => (
                <li
                  key={event.slug}
                  className={`pixel-frame grid content-start gap-2 bg-surface p-6 transition-transform duration-300 ease-calm motion-safe:hover:-translate-y-1 ${
                    event.status === 'archived' ? '[--frame:var(--line)]' : '[--frame:var(--action)]'
                  }`}
                >
                  <p className="font-pixel text-sm tracking-wider text-ink-soft uppercase">
                    {event.year}
                    {event.status === 'archived' ? ' · Arşiv' : ' · Yayında'}
                  </p>
                  <h3 className="text-xl font-semibold">
                    <Link href={`/etkinlik/${event.slug}`} className={textLink}>
                      {event.name}
                    </Link>
                  </h3>
                  {event.location && <p className="text-ink-soft">{event.location}</p>}
                  {event.description && <p className="line-clamp-3 max-w-prose">{event.description}</p>}
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>
    </>
  );
}
