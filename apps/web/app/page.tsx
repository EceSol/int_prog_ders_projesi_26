import Link from 'next/link';
import { CarpetBand } from '@/components/carpet';
import { textLink } from '@/components/ui';
import { listPublicEvents } from '@/lib/server-api';
import { SITE_NAME } from '@/lib/site';

export default async function HomePage() {
  const { items } = await listPublicEvents();
  return (
    <>
      <CarpetBand id="ana-bordur" />
      <div className="mx-auto max-w-4xl px-5 py-10 sm:px-8">
        <header className="flex flex-wrap items-baseline justify-between gap-x-8 gap-y-3">
          <h1 className="text-4xl font-bold tracking-tight">{SITE_NAME}</h1>
          <Link href="/giris" className={textLink}>
            Giriş yap
          </Link>
        </header>
        <main className="mt-12">
          <h2 className="text-2xl font-bold">Etkinlikler</h2>
          {items.length === 0 ? (
            <p className="mt-4">Şu an yayında bir etkinlik yok.</p>
          ) : (
            <ul className="mt-4 divide-y divide-line border-y border-line">
              {items.map((event) => (
                <li key={event.slug} className="py-5">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-6">
                    <h3 className="text-xl font-semibold">
                      <Link href={`/etkinlik/${event.slug}`} className={textLink}>
                        {event.name}
                      </Link>
                    </h3>
                    <span className="text-ink-soft">
                      {event.year}
                      {event.status === 'archived' && ' · Arşiv'}
                    </span>
                  </div>
                  {event.location && <p className="mt-1 text-ink-soft">{event.location}</p>}
                  {event.description && <p className="mt-2 max-w-prose">{event.description}</p>}
                </li>
              ))}
            </ul>
          )}
        </main>
      </div>
    </>
  );
}
