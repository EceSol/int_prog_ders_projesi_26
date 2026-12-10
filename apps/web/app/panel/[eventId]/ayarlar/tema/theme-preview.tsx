'use client';

import {
  DEFAULT_THEME_TOKENS,
  HOME_SECTION_LABELS,
  type HOME_SECTIONS,
  type ThemeTokens,
} from '@gamejam/shared';
import { useEffect, useRef } from 'react';
import { isHexColor, themeVariables } from '@/lib/theme';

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
 * Canlı ön izleme. İlk çizimin renklerini sayfadaki <style nonce> verir (yanıp sönme olmasın);
 * kutular değişince değişkenler tarayıcı API'siyle yazılır. Üretimdeki CSP satır içi style
 * özniteliğini engeller ama bu yolu engellemez.
 */
export function ThemePreview({
  eventName,
  year,
  tokens,
}: {
  eventName: string;
  year: number;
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

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const variables = themeVariables({
      primary: valid(primary, DEFAULT_THEME_TOKENS.primary),
      accent: valid(accent, DEFAULT_THEME_TOKENS.accent),
      background: valid(background, DEFAULT_THEME_TOKENS.background),
      font,
    });
    for (const [name, value] of Object.entries(variables)) element.style.setProperty(name, value);
  }, [primary, accent, background, font]);

  return (
    <div
      ref={ref}
      id="theme-preview"
      data-site=""
      className="overflow-hidden rounded-control border border-line bg-(--t-bg) text-(--t-on-bg) [font-family:var(--t-font)]"
    >
      <div className={`bg-(--t-primary) px-5 text-(--t-on-primary) ${HERO[layout]}`}>
        <p className="font-semibold">{year}</p>
        <p className={`wrap-anywhere ${TITLE[layout]}`}>{eventName}</p>
        <div aria-hidden="true" className="mt-4 h-1.5 w-16 bg-(--t-accent)" />
      </div>
      <div className="grid gap-3 px-5 py-5">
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
  );
}
