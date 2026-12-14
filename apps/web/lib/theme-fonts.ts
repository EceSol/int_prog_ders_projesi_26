import { Atkinson_Hyperlegible, Pixelify_Sans, Space_Grotesk } from 'next/font/google';

/**
 * Etkinlik temasında seçilebilen yazı tipleri. Dosya yüklenmez, yalnızca bu listeden seçilir.
 * Yazı tipleri yalnızca etkinlik sayfasının sarmalayıcısına sınıf olarak eklenir; panel etkilenmez.
 */
const spaceGrotesk = Space_Grotesk({
  subsets: ['latin', 'latin-ext'],
  variable: '--font-space-grotesk',
  display: 'swap',
});
const atkinson = Atkinson_Hyperlegible({
  subsets: ['latin', 'latin-ext'],
  weight: ['400', '700'],
  variable: '--font-atkinson',
  display: 'swap',
});
export const pixelify = Pixelify_Sans({
  subsets: ['latin', 'latin-ext'],
  variable: '--font-pixelify',
  display: 'swap',
});

export const THEME_FONT_CLASSES = `${spaceGrotesk.variable} ${atkinson.variable} ${pixelify.variable}`;
