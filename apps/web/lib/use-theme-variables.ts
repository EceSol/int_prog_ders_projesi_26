'use client';

import { type RefObject, useLayoutEffect } from 'react';
import type { ThemeTokens } from '@gamejam/shared';
import { themeVariables } from './theme';

/**
 * Temanın CSS değişkenlerini öğeye tarayıcı API'siyle (CSSOM: element.style.setProperty) yazar.
 *
 * Neden: Sayfadaki <style nonce> yalnızca ilk yüklemede çalışır. Next.js'in <Link> ile istemci tarafı geçişinde
 * rota verisi ayrı bir istekle gelir ve o isteğin nonce'u belgenin CSP'siyle uyuşmaz; tarayıcı o <style>'ı
 * reddeder ve tema kaybolur. CSP, CSSOM üzerinden yazılan stili engellemez (engellediği şey HTML'deki satır içi
 * style özniteliği ve nonce'suz <style>'dır). Öğeye doğrudan yazılan değer, aynı öğeyi hedefleyen <style>
 * kuralından da güçlüdür: ikisi birlikte varsa sonuç aynıdır, <style> reddedilirse yalnızca bu kalır.
 *
 * useLayoutEffect: değişkenler tarayıcı ilk çizimi yapmadan yazılır, renkler "yanıp sönmez".
 */
export function useThemeVariables(
  ref: RefObject<HTMLElement | null>,
  { primary, accent, background, font }: Pick<ThemeTokens, 'primary' | 'accent' | 'background' | 'font'>,
) {
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const variables = themeVariables({ primary, accent, background, font });
    for (const [name, value] of Object.entries(variables)) element.style.setProperty(name, value);
  }, [ref, primary, accent, background, font]);
}
