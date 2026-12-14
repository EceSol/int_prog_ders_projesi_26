import Link from 'next/link';
import { Wordmark } from '@/components/brand';
import { Countdown } from '@/components/countdown';
import { Run } from '@/components/run';
import { buttonClass, textLink } from '@/components/ui';
import { getPublicSite, listPublicEvents } from '@/lib/server-api';
import { describeStages, nextMilestone } from '@/lib/stages';

/**
 * Ana sayfa: yayındaki ilk etkinlik koşunun kendisidir. Gece göğünde başlık, sağ üstte sıradaki tarihe kalan süre,
 * altta takvimin ufuk çizgisi. Altında bütün etkinlikler (arşiv dahil) listelenir.
 */
export default async function HomePage() {
  const { items } = await listPublicEvents();
  const featured = items.find((event) => event.status === 'published');
  const site = featured ? await getPublicSite(featured.slug) : null;
  const rows = site ? describeStages(site.stages, site.now) : [];
  const milestone = site ? nextMilestone(site.stages, site.now) : null;
  // Başvuru bağlantısı yalnızca başvuru sürerken görünür (etkinlik sayfasındaki ölçütle aynı).
  const applying = rows.some((row) => row.stage === 'application' && row.progress === 'current');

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

        <div className="mx-auto grid max-w-6xl gap-x-12 gap-y-10 px-5 pt-14 sm:px-8 sm:pt-20 lg:grid-cols-[minmax(0,1fr)_auto]">
          <div>
            <p className="font-pixel text-sm tracking-widest text-turquoise uppercase">
              Balıkesir Üniversitesi · Teknokent
            </p>
            <h1 className="mt-4 max-w-3xl font-pixel text-[2.75rem] leading-[0.95] sm:text-7xl">
              Oyun Geliştirme Kampı ve Game Jam
            </h1>
            <p className="mt-6 max-w-xl text-lg text-snow/85">
              Kampta oyun geliştirmeyi öğren, takımını kur, Game Jam’de oyununu teslim et. Başvurudan sonuca
              her adım burada.
            </p>
            {site && (
              <div className="mt-9 flex flex-wrap items-center gap-x-5 gap-y-4">
                {applying && (
                  <Link
                    href={`/basvuru?etkinlik=${encodeURIComponent(site.slug)}`}
                    className="pixel-block inline-flex min-h-13 items-center justify-center px-7 font-pixel text-xl tracking-wide text-night transition-[translate] duration-150 ease-calm [--block:var(--turquoise)] hover:[--block:#74dade] focus-visible:outline-offset-[6px] active:translate-y-0.5"
                  >
                    Başvur ▸
                  </Link>
                )}
                <Link href={`/etkinlik/${encodeURIComponent(site.slug)}`} className={buttonClass('onNight')}>
                  Etkinlik sayfası
                </Link>
              </div>
            )}
          </div>
          {milestone && site && (
            <div className="self-start lg:pt-2 lg:text-right">
              <Countdown
                key={milestone.at}
                label={milestone.label}
                target={milestone.at}
                serverNow={site.now}
              />
            </div>
          )}
        </div>

        {site && rows.length > 0 ? (
          <section aria-label={`${site.name} takvimi`} className="mx-auto mt-16 max-w-6xl px-5 pb-12 sm:px-8">
            <Run rows={rows} live={site.status !== 'archived'} tone="sky" />
          </section>
        ) : (
          <div className="mx-auto mt-16 max-w-6xl px-5 pb-12 sm:px-8">
            <div className="horizon ground-pebbles h-6 bg-bottom" />
          </div>
        )}
      </div>

      <main className="mx-auto max-w-6xl px-5 py-14 sm:px-8">
        <h2 className="font-pixel text-3xl">Etkinlikler</h2>
        {items.length === 0 ? (
          <p className="mt-4">Şu an yayında bir etkinlik yok.</p>
        ) : (
          <ul className="mt-6 grid gap-6 md:grid-cols-2">
            {items.map((event) => (
              <li
                key={event.slug}
                className={`pixel-frame grid content-start gap-2 bg-surface p-6 ${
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
      </main>
    </>
  );
}
