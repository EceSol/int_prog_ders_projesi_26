import { CATEGORY_LABELS } from '@gamejam/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { CarpetBand } from '@/components/carpet';
import { buttonClass, textLink } from '@/components/ui';
import { getPublicGame } from '@/lib/server-api';

type Params = Promise<{ slug: string; oyun: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { slug, oyun } = await params;
  const page = await getPublicGame(slug, oyun);
  if (!page) return { title: 'Oyun bulunamadı' };
  return {
    title: `${page.game.title} · ${page.event.name} ${page.event.year}`,
    description: page.game.description ? page.game.description.slice(0, 160) : undefined,
  };
}

/**
 * Herkese açık oyun sayfası. Tarayıcıda oynanan oyun bir iframe'de açılır: sandbox="allow-scripts" (allow-same-origin YOK)
 * oyunu sitenin çerezinden, oturumundan ve verisinden yalıtır; aynı yalıtımı oyun adresinin kendi yanıt başlığı
 * (CSP sandbox) da sağlar. Yayımlanmamış ya da olmayan oyun aynı 404'ü verir.
 */
export default async function PublicGamePage({ params }: { params: Params }) {
  const { slug, oyun } = await params;
  const page = await getPublicGame(slug, oyun);
  if (!page) notFound();

  const { game, version, team } = page;
  return (
    <>
      <CarpetBand id="oyun-bordur" />
      <main className="mx-auto grid max-w-4xl grid-cols-1 gap-10 px-5 py-12 sm:px-8">
        <header>
          <p className="font-semibold">
            <Link href={`/etkinlik/${page.event.slug}/oyunlar`} className={textLink}>
              {page.event.name} {page.event.year} · Oyunlar
            </Link>
          </p>
          <h1 className="mt-2 text-4xl font-bold tracking-tight wrap-anywhere">{game.title}</h1>
          <p className="mt-2 text-ink-soft">
            {[`${team.number}. ${team.name}`, game.genre, game.engine].filter(Boolean).join(' · ')}
          </p>
        </header>

        {version.playUrl && (
          <section aria-labelledby="oyna" className="grid grid-cols-1 gap-3">
            <h2 id="oyna" className="text-2xl font-bold">
              Oyna
            </h2>
            <iframe
              src={version.playUrl}
              title={`${game.title} oyunu`}
              sandbox="allow-scripts"
              allowFullScreen
              referrerPolicy="no-referrer"
              loading="lazy"
              className="aspect-4/3 max-h-[80dvh] w-full rounded-control border border-line bg-ground"
            />
            <p className="text-[0.9375rem] text-ink-soft">
              Oyun, sitenin geri kalanından ayrı ve kısıtlı bir kutuda çalışır.{' '}
              <a href={version.playUrl} target="_blank" rel="noopener noreferrer" className={textLink}>
                Yeni sekmede aç
              </a>
            </p>
          </section>
        )}

        {version.downloadUrl && (
          <section aria-labelledby="indir" className="grid grid-cols-1 justify-items-start gap-3">
            <h2 id="indir" className="text-2xl font-bold">
              İndir
            </h2>
            <p className="max-w-prose text-ink-soft">
              Bu bağlantı takımın kendi verdiği dış adrestir; site içeriğini denetlemez. İndirdiğin dosyayı
              açmadan önce kendi güvenlik önlemlerini kullan.
            </p>
            <a
              href={version.downloadUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={buttonClass('quiet')}
            >
              İndirme bağlantısını aç
            </a>
          </section>
        )}

        <section aria-labelledby="hakkinda" className="grid grid-cols-1 gap-4">
          <h2 id="hakkinda" className="text-2xl font-bold">
            Oyun hakkında
          </h2>
          {game.description && (
            <p className="max-w-prose whitespace-pre-line wrap-anywhere">{game.description}</p>
          )}
          {game.instructions && (
            <div className="grid max-w-prose gap-1">
              <h3 className="font-bold">Nasıl oynanır</h3>
              <p className="whitespace-pre-line wrap-anywhere">{game.instructions}</p>
            </div>
          )}
          <dl className="grid max-w-prose gap-x-6 gap-y-2 sm:grid-cols-[10rem_1fr]">
            {game.technologies.length > 0 && (
              <div className="grid gap-0.5 sm:contents">
                <dt className="text-ink-soft">Teknolojiler</dt>
                <dd>{game.technologies.join(', ')}</dd>
              </div>
            )}
            {(game.videoUrl || game.sourceUrl) && (
              <div className="grid gap-0.5 sm:contents">
                <dt className="text-ink-soft">Bağlantılar</dt>
                <dd className="grid gap-1">
                  {game.videoUrl && (
                    <a href={game.videoUrl} target="_blank" rel="noopener noreferrer" className={textLink}>
                      Tanıtım videosu
                    </a>
                  )}
                  {game.sourceUrl && (
                    <a href={game.sourceUrl} target="_blank" rel="noopener noreferrer" className={textLink}>
                      Kaynak kod
                    </a>
                  )}
                </dd>
              </div>
            )}
          </dl>
        </section>

        {page.screenshots.length > 0 && (
          <section aria-labelledby="gorseller" className="grid grid-cols-1 gap-4">
            <h2 id="gorseller" className="text-2xl font-bold">
              Ekran görüntüleri
            </h2>
            <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {page.screenshots.map((shot, index) => (
                <li key={shot.fileId}>
                  <img
                    src={`/api/public/files/${shot.fileId}`}
                    alt={`${game.title} ekran görüntüsü ${index + 1}`}
                    loading="lazy"
                    className="aspect-video w-full rounded-control border border-line bg-ground object-contain"
                  />
                </li>
              ))}
            </ul>
          </section>
        )}

        {page.members.length > 0 && (
          <section aria-labelledby="takim" className="grid grid-cols-1 gap-3">
            <h2 id="takim" className="text-2xl font-bold">
              Takım
            </h2>
            <p className="text-ink-soft">Kişisel veriyi korumak için adlar kısaltılarak gösterilir.</p>
            <ul className="grid gap-1">
              {page.members.map((member, index) => (
                <li key={`${member.name}-${index}`}>
                  <span className="font-semibold">{member.name}</span> · {CATEGORY_LABELS[member.category]}
                  {member.duty && ` · ${member.duty}`}
                </li>
              ))}
            </ul>
          </section>
        )}
      </main>
    </>
  );
}
