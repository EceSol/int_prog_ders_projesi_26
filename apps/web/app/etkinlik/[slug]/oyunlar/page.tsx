import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { SkyBand } from '@/components/brand';
import { Gamepad } from '@/components/sprites';
import { EmptyState, textLink } from '@/components/ui';
import { getPublicGames } from '@/lib/server-api';

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const list = await getPublicGames((await params).slug);
  return { title: list ? `Oyunlar · ${list.event.name} ${list.event.year}` : 'Etkinlik bulunamadı' };
}

/** Herkese açık oyunlar: yalnızca organizatörün yayımladıkları. Taslak etkinlik ve olmayan etkinlik aynı 404'ü verir. */
export default async function PublicGamesPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const list = await getPublicGames(slug);
  if (!list) notFound();

  return (
    <>
      <SkyBand />
      <main className="mx-auto grid max-w-5xl grid-cols-1 gap-8 px-5 py-12 sm:px-8">
        <header>
          <p className="font-semibold">
            <Link href={`/etkinlik/${list.event.slug}`} className={textLink}>
              {list.event.name} {list.event.year}
            </Link>
          </p>
          <h1 className="mt-2 text-4xl font-bold tracking-tight">Oyunlar</h1>
          <p className="mt-2 max-w-prose text-ink-soft">
            Takımların jam’de geliştirdiği oyunlar. Tarayıcıda oynanan oyunlar ayrı, kısıtlı bir kutuda
            açılır.
          </p>
        </header>

        {list.games.length === 0 ? (
          <EmptyState title="Henüz yayımlanmış oyun yok">
            Oyunlar jam bittikten sonra, organizatörün onayıyla burada görünür.
          </EmptyState>
        ) : (
          <ul className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {list.games.map((game) => (
              <li
                key={game.slug}
                className="pixel-frame grid content-start gap-3 bg-surface p-4 transition-transform duration-300 ease-calm [--frame:var(--line)] hover:[--frame:var(--action)] motion-safe:hover:-translate-y-1"
              >
                {game.coverFileId ? (
                  <img
                    src={`/api/public/files/${game.coverFileId}`}
                    alt={`${game.title} kapak görseli`}
                    loading="lazy"
                    className="aspect-video w-full rounded-control bg-ground object-cover"
                  />
                ) : (
                  <div aria-hidden="true" className="sky flex aspect-video items-center justify-center">
                    <Gamepad className="h-14 w-auto text-snow" />
                  </div>
                )}
                <h2 className="text-xl font-bold wrap-anywhere">
                  <Link href={`/etkinlik/${list.event.slug}/oyunlar/${game.slug}`} className={textLink}>
                    {game.title}
                  </Link>
                </h2>
                <p className="text-[0.9375rem] text-ink-soft">
                  {[game.teamName, game.genre, game.engine].filter(Boolean).join(' · ')}
                </p>
                {game.playable && <p className="text-[0.9375rem] font-semibold">Tarayıcıda oynanır</p>}
              </li>
            ))}
          </ul>
        )}
      </main>
    </>
  );
}
