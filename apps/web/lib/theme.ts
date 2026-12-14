import { DEFAULT_THEME_TOKENS, type ThemeTokens, themeTokensSchema } from '@gamejam/shared';

/** Yazı tipi yığınları. --font-* değişkenlerini next/font tanımlar (lib/theme-fonts.ts). */
export const THEME_FONT_STACKS: Record<ThemeTokens['font'], string> = {
  system: 'system-ui, sans-serif',
  'space-grotesk': 'var(--font-space-grotesk), system-ui, sans-serif',
  atkinson: 'var(--font-atkinson), system-ui, sans-serif',
  pixelify: 'var(--font-pixelify), system-ui, sans-serif',
};

/** Bir rengin göreli parlaklığı (WCAG 2.x tanımı). */
function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((start) => {
    const channel = Number.parseInt(hex.slice(start, start + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** İki renk arasındaki kontrast oranı: 1 (aynı) ile 21 (siyah-beyaz) arası. */
export function contrastRatio(a: string, b: string) {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (light + 0.05) / (dark + 0.05);
}

/**
 * Bir rengin üstüne yazılacak metin rengi. Beyaz yeterli okunuyorsa (AA: 4,5) beyaz, değilse siyah.
 * Siyah ile beyazdan biri her renkte en az 4,58 verir: hangi renk seçilirse seçilsin metin okunur.
 */
export function readableOn(hex: string): '#ffffff' | '#000000' {
  return contrastRatio(hex, '#ffffff') >= 4.5 ? '#ffffff' : '#000000';
}

export const isHexColor = (value: string) => /^#[0-9a-fA-F]{6}$/.test(value);

/** Temanın CSS değişkenleri. Değerler doğrulanmış #RRGGBB renkleri ve sabit yazı tipi yığınlarıdır. */
export function themeVariables(tokens: Pick<ThemeTokens, 'primary' | 'accent' | 'background' | 'font'>) {
  return {
    '--t-primary': tokens.primary,
    '--t-on-primary': readableOn(tokens.primary),
    '--t-accent': tokens.accent,
    '--t-on-accent': readableOn(tokens.accent),
    '--t-bg': tokens.background,
    '--t-on-bg': readableOn(tokens.background),
    '--t-font': THEME_FONT_STACKS[tokens.font],
    // Başlık yazısı: organizatör bir yazı tipi seçtiyse o, "sistem" bıraktıysa sitenin piksel yazısı.
    '--t-display': tokens.font === 'system' ? THEME_FONT_STACKS.pixelify : THEME_FONT_STACKS[tokens.font],
  } as const;
}

/** <style nonce> içine konan kural. Üretimde satır içi style özniteliği CSP ile engellenir, bu yol serbesttir. */
export function themeCss(tokens: ThemeTokens, selector: string) {
  const declarations = Object.entries(themeVariables(tokens)).map(([name, value]) => `${name}:${value}`);
  return `${selector}{${declarations.join(';')}}`;
}

/** Veritabanından gelen temaya güvenilmez: bozuksa varsayılana düşülür, CSS'e asla ham değer girmez. */
export function safeTokens(raw: unknown): ThemeTokens {
  const parsed = themeTokensSchema.safeParse(raw);
  return parsed.success ? parsed.data : DEFAULT_THEME_TOKENS;
}
