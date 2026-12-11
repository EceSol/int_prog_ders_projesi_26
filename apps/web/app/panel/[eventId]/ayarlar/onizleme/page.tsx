import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { SiteView } from '@/components/site-view';
import { textLink } from '@/components/ui';
import { getNonce, isClientNavigation } from '@/lib/nonce';
import { getPanelEvent, getPreview } from '@/lib/server-api';
import { safeTokens, themeCss } from '@/lib/theme';
import { THEME_FONT_CLASSES } from '@/lib/theme-fonts';

export const metadata: Metadata = { title: 'Ayarlar · Ön izleme' };

/** Organizatör için etkinlik sayfası: taslak da görünür. Herkese açık sayfayla aynı görünümü kullanır. */
export default async function PreviewPage({ params }: { params: Promise<{ eventId: string }> }) {
  const { eventId } = await params;
  const [event, site] = await Promise.all([getPanelEvent(eventId), getPreview(eventId)]);
  if (!event || !site) notFound();

  const theme = safeTokens(site.theme);
  const nonce = await getNonce();
  const clientNavigation = await isClientNavigation();
  const published = event.status !== 'draft';
  return (
    <div className="grid gap-4">
      <div role="status" className="rounded-control bg-surface px-4 py-3">
        <p className="font-semibold">Ön izleme</p>
        <p className="mt-1 text-ink-soft">
          {published ? (
            <>
              Etkinlik yayında. Ziyaretçiler bu sayfayı{' '}
              <Link href={`/etkinlik/${event.slug}`} className={textLink}>
                /etkinlik/{event.slug}
              </Link>{' '}
              adresinde görür.
            </>
          ) : (
            'Etkinlik taslak: bu sayfayı yalnızca organizatörler görür. Yayınlanınca ziyaretçilere açılır.'
          )}
        </p>
      </div>
      <div className={`${THEME_FONT_CLASSES} overflow-hidden rounded-control border border-line`}>
        {/* İlk boyama için; istemci geçişinde konmaz, tema SiteView'da CSSOM ile uygulanır (bkz. ThemeBox). */}
        {!clientNavigation && (
          <style nonce={nonce} suppressHydrationWarning>
            {themeCss(theme, '#site-theme')}
          </style>
        )}
        <SiteView site={{ ...site, theme }} mode="preview" />
      </div>
    </div>
  );
}
