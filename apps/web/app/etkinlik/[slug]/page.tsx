import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { SiteView } from '@/components/site-view';
import { getNonce } from '@/lib/nonce';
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
  const nonce = await getNonce();
  return (
    <div className={THEME_FONT_CLASSES}>
      {/* Üretimde satır içi style özniteliği CSP ile engellenir; nonce'lu <style> serbesttir. */}
      <style nonce={nonce} suppressHydrationWarning>
        {themeCss(theme, '#site-theme')}
      </style>
      <SiteView site={{ ...site, theme }} />
    </div>
  );
}
