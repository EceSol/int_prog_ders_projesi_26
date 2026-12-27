import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { MediaGallery, MediaPagination } from '@/components/media-gallery';
import { SiteView } from '@/components/site-view';
import { getPublicSite, getNotices, getPublicMedia } from '@/lib/server-api';
import { safeTokens } from '@/lib/theme';
import { themeStylesheet } from '@/lib/theme-stylesheet';
import { THEME_FONT_CLASSES } from '@/lib/theme-fonts';

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const site = await getPublicSite((await params).slug);
  if (!site) return { title: 'Etkinlik bulunamadı' };
  return {
    title: `${site.name} ${site.year}`,
    description: site.description ? site.description.slice(0, 160) : undefined,
  };
}

/** Herkese açık etkinlik sayfası. Taslak ve olmayan etkinlik aynı 404'ü verir. */
export default async function PublicEventPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ paylasimSayfasi?: string | string[] }>;
}) {
  const site = await getPublicSite((await params).slug);
  if (!site) notFound();
  const { paylasimSayfasi } = await searchParams;
  const value = typeof paylasimSayfasi === 'string' ? Number(paylasimSayfasi) : 1;
  const page = Number.isSafeInteger(value) && value > 0 ? value : 1;
  const [notices, media] = await Promise.all([getNotices(site.slug), getPublicMedia(site.slug, page)]);

  // Tema veritabanından gelir: bozuksa varsayılana düşülür, CSS'e ham değer girmez.
  const theme = safeTokens(site.theme);
  // Tema, aynı siteden gelen bir stil dosyasıyla uygulanır (bkz. tema.css/route.ts): CSP buna nonce'suz izin
  // verir, tam yüklemede de <Link> geçişinde de çalışır. React stil dosyası yüklenmeden sayfayı göstermez,
  // renkler sıçramaz. Adresteki özet, tema değişince eski önbelleği devre dışı bırakır.
  const { version } = themeStylesheet(site.theme);
  const href = `/etkinlik/${encodeURIComponent(site.slug)}/tema.css?s=${version}`;
  return (
    <div className={THEME_FONT_CLASSES}>
      <link rel="stylesheet" href={href} precedence="theme" />
      <SiteView
        site={{ ...site, theme }}
        notices={notices}
        media={
          <>
            <MediaGallery items={media.items} />
            <MediaPagination
              data={media}
              href={(next) => `/etkinlik/${site.slug}?paylasimSayfasi=${next}#paylasimlar`}
            />
            {site.status === 'archived' && (
              <Link
                className="justify-self-start font-semibold underline underline-offset-4"
                href={`/arsiv?event=${site.slug}`}
              >
                Etkinliğin paylaşım arşivi
              </Link>
            )}
          </>
        }
      />
    </div>
  );
}
