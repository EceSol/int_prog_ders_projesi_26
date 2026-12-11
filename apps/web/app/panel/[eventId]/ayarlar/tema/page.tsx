import { DEFAULT_THEME_TOKENS, THEME_FONT_LABELS, THEME_LAYOUT_LABELS } from '@gamejam/shared';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ColorSwatch } from '@/components/color-swatch';
import { EmptyState } from '@/components/ui';
import { getNonce, isClientNavigation } from '@/lib/nonce';
import { getSettingsOverview, getThemes } from '@/lib/server-api';
import { safeTokens, themeCss } from '@/lib/theme';
import { THEME_FONT_CLASSES } from '@/lib/theme-fonts';
import { formatDateTime } from '@/lib/time';
import { ActivateThemeButton } from './activate-theme-button';
import { ThemeEditor } from './theme-editor';

export const metadata: Metadata = { title: 'Ayarlar · Tema' };

export default async function ThemePage({ params }: { params: Promise<{ eventId: string }> }) {
  const { eventId } = await params;
  const [overview, themes] = await Promise.all([getSettingsOverview(eventId), getThemes(eventId)]);
  if (!overview) notFound();

  const readOnly = overview.event.status === 'archived';
  const active = themes.items.find((item) => item.active) ?? null;
  const initial = active ? safeTokens(active.tokens) : DEFAULT_THEME_TOKENS;
  const nonce = await getNonce();
  const clientNavigation = await isClientNavigation();

  // Renkli kutuların ilk boyaması için sınıflar: üretimde satır içi style özniteliği CSP ile engellenir.
  // İstemci geçişinde bu <style> konmaz (reddedilirdi); renk ColorSwatch'ta tarayıcıda CSSOM ile yazılır.
  const versions = themes.items.map((item) => ({ ...item, tokens: safeTokens(item.tokens) }));
  const swatchCss = versions
    .map(
      ({ version, tokens }) =>
        `.tv-${version}-p{background-color:${tokens.primary}}.tv-${version}-a{background-color:${tokens.accent}}.tv-${version}-b{background-color:${tokens.background}}`,
    )
    .join('');

  return (
    <div className={`${THEME_FONT_CLASSES} grid gap-10`}>
      {!clientNavigation && (
        <style nonce={nonce} suppressHydrationWarning>
          {themeCss(initial, '#theme-preview') + swatchCss}
        </style>
      )}
      <div>
        <h2 className="text-2xl font-bold">Tema</h2>
        <p className="mt-1 max-w-prose text-ink-soft">
          Etkinlik sayfasının renkleri, yazı tipi, yerleşimi ve bölümleri.
        </p>
        <div className="mt-6">
          <ThemeEditor
            eventId={overview.event.id}
            eventName={overview.event.name}
            year={overview.event.year}
            active={active}
            initial={initial}
            readOnly={readOnly}
          />
        </div>
      </div>

      <section aria-labelledby="surumler" className="max-w-2xl">
        <h3 id="surumler" className="text-xl font-bold">
          Sürümler
        </h3>
        {versions.length === 0 ? (
          <div className="mt-3">
            <EmptyState title="Henüz tema kaydedilmedi">
              Etkinlik şimdilik varsayılan renklerle görünüyor. Yukarıdan bir tema kaydedince ilk sürüm
              oluşur.
            </EmptyState>
          </div>
        ) : (
          <ul className="mt-3 divide-y divide-line border-y border-line">
            {versions.map((item) => (
              <li key={item.id} className="flex flex-wrap items-center gap-x-4 gap-y-3 py-4">
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">
                    Sürüm {item.version}
                    {item.active && ' · Etkin'}
                  </p>
                  <p className="text-ink-soft">
                    {formatDateTime(item.createdAt)} · {item.createdByName ?? 'Bilinmiyor'}
                  </p>
                  <p className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1">
                    {(
                      [
                        ['p', 'Ana', item.tokens.primary],
                        ['a', 'Vurgu', item.tokens.accent],
                        ['b', 'Zemin', item.tokens.background],
                      ] as const
                    ).map(([suffix, label, color]) => (
                      <span key={suffix} className="inline-flex items-center gap-1.5">
                        <ColorSwatch
                          color={color}
                          className={`size-5 rounded-control border border-field tv-${item.version}-${suffix}`}
                        />
                        <span className="text-[0.9375rem]">
                          {label} <span className="font-mono">{color}</span>
                        </span>
                      </span>
                    ))}
                  </p>
                  <p className="mt-1 text-[0.9375rem] text-ink-soft">
                    {THEME_LAYOUT_LABELS[item.tokens.layout]} yerleşim · {THEME_FONT_LABELS[item.tokens.font]}
                  </p>
                </div>
                {!item.active && !readOnly && (
                  <ActivateThemeButton eventId={overview.event.id} themeId={item.id} version={item.version} />
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
