import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { createHash } from 'node:crypto';
import { SiteView } from '@/components/site-view';
import { getPublicSite } from '@/lib/server-api';
import { safeTokens, themeCss } from '@/lib/theme';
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
export default async function PublicEventPage({ params }: { params: Promise<{ slug: string }> }) {
  const site = await getPublicSite((await params).slug);
  if (!site) notFound();

  // Tema veritabanından gelir: bozuksa varsayılana düşülür, CSS'e ham değer girmez.
  const theme = safeTokens(site.theme);
  // Tema, aynı siteden gelen bir stil dosyasıyla uygulanır (bkz. tema.css/route.ts): CSP buna nonce'suz izin
  // verir, tam yüklemede de <Link> geçişinde de çalışır. React stil dosyası yüklenmeden sayfayı göstermez,
  // renkler sıçramaz. Adresteki özet, tema değişince eski önbelleği devre dışı bırakır.
  const version = createHash('sha256').update(themeCss(theme, '#site-theme')).digest('hex').slice(0, 12);
  const href = `/etkinlik/${encodeURIComponent(site.slug)}/tema.css?s=${version}`;
  return (
    <div className={THEME_FONT_CLASSES}>
      <link rel="stylesheet" href={href} precedence="theme" />
      <SiteView site={{ ...site, theme }} />
    </div>
  );
}
