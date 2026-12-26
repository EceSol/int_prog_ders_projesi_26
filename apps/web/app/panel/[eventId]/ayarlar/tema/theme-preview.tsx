'use client';

import {
  DEFAULT_THEME_TOKENS,
  HOME_SECTION_LABELS,
  type HOME_SECTIONS,
  type ThemeTokens,
} from '@gamejam/shared';
import { useRef } from 'react';
import { isHexColor } from '@/lib/theme';
import { useThemeVariables } from '@/lib/use-theme-variables';

const HERO: Record<ThemeTokens['layout'], string> = {
  classic: 'py-8',
  poster: 'py-14',
  compact: 'py-4',
};
const TITLE: Record<ThemeTokens['layout'], string> = {
  classic: 'text-2xl font-bold',
  poster: 'text-4xl font-black',
  compact: 'text-lg font-bold',
};

const valid = (value: string, fallback: string) => (isHexColor(value) ? value : fallback);

/**
 * Canlı ön izleme. Renkler her zaman tarayıcı API'siyle (CSSOM) yazılır: kutular değişince güncellenir ve
 * <Link> ile istemci geçişinde de çalışır (o geçişte sayfadaki <style nonce> reddedilirdi). İlk yüklemede
 * sunucunun <style nonce> kuralı ilk boyamayı verir. Üretimdeki CSP satır içi style özniteliğini engeller
 * ama bu yolu engellemez.
 */
export function ThemePreview({
  eventName,
  year,
  tokens,
  logoId,
  coverId,
  backgroundId,
}: {
  eventName: string;
  year: number;
  logoId: string;
  coverId: string;
  backgroundId: string;
  tokens: {
    primary: string;
    accent: string;
    background: string;
    font: ThemeTokens['font'];
    layout: ThemeTokens['layout'];
    sections: string[];
  };
}) {
  const ref = useRef<HTMLDivElement>(null);
  const { primary, accent, background, font, layout, sections } = tokens;

  // Yarım yazılmış renk (örn. "#12") varsayılana düşer: CSS'e geçersiz değer girmez.
  useThemeVariables(ref, {
    primary: valid(primary, DEFAULT_THEME_TOKENS.primary),
    accent: valid(accent, DEFAULT_THEME_TOKENS.accent),
    background: valid(background, DEFAULT_THEME_TOKENS.background),
    font,
  });

  return (
    <div
      ref={ref}
      id="theme-preview"
      data-site=""
      className="overflow-hidden rounded-control border border-line bg-(--t-bg) text-(--t-on-bg) [font-family:var(--t-font)]"
    >
      <div className={`bg-(--t-primary) px-5 text-(--t-on-primary) ${HERO[layout]}`}>
        {logoId && (
          <img src={'/api/files/' + logoId} alt="" className="mb-3 max-h-12 max-w-full object-contain" />
        )}
        <p className="font-semibold">{year}</p>
        <p className={`wrap-anywhere ${TITLE[layout]}`}>{eventName}</p>
        <div aria-hidden="true" className="mt-4 h-1.5 w-16 bg-(--t-accent)" />
      </div>
      {coverId && <img src={'/api/files/' + coverId} alt="" className="aspect-[3/1] w-full object-cover" />}
      <div className={'relative isolate' + (backgroundId ? ' p-2' : '')}>
        {backgroundId && (
          <img
            src={'/api/files/' + backgroundId}
            alt=""
            className="absolute inset-0 -z-10 size-full object-cover"
          />
        )}
        <div className="grid gap-3 bg-(--t-bg) px-5 py-5">
          <p className="font-semibold">Sayfadaki bölümler</p>
          {sections.length === 0 ? (
            <p className="italic">Hiç bölüm seçilmedi: sayfada yalnızca üst şerit görünür.</p>
          ) : (
            <ol className="grid gap-1">
              {sections.map((key, index) => (
                <li key={key}>
                  {index + 1}. {HOME_SECTION_LABELS[key as (typeof HOME_SECTIONS)[number]] ?? key}
                </li>
              ))}
            </ol>
          )}
          <p className="inline-block w-fit bg-(--t-accent) px-3 py-1.5 font-semibold text-(--t-on-accent)">
            Vurgu rengi
          </p>
        </div>
      </div>
    </div>
  );
}
