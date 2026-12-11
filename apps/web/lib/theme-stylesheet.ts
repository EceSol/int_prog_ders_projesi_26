import { createHash } from 'node:crypto';
import { safeTokens, themeCss } from './theme';

/**
 * Etkinlik sayfasının tema stil dosyası ve içeriğinin özeti. Sayfa adresi özetle kurar, stil dosyası aynı
 * özeti hesaplayıp istenenle karşılaştırır: ikisi aynı işlevden geçtiği için aynı tema her yerde aynı özeti verir.
 * Tema veritabanından gelir: bozuksa varsayılana düşülür, CSS'e ham değer girmez.
 */
export function themeStylesheet(raw: unknown) {
  const css = themeCss(safeTokens(raw), '#site-theme');
  return { css, version: createHash('sha256').update(css).digest('hex').slice(0, 12) };
}
