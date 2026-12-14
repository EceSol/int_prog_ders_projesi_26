import type { Metadata, Viewport } from 'next';
import { Sofia_Sans } from 'next/font/google';
import { connection } from 'next/server';
import type { ReactNode } from 'react';
import { SITE_NAME } from '@/lib/site';
import { pixelify } from '@/lib/theme-fonts';
import './globals.css';

// Kılavuzdaki Bahnschrift yalnızca Windows'ta var; Sofia Sans aynı DIN ailesinden, açık lisanslı ve Türkçe harfleri tam.
const sofia = Sofia_Sans({ subsets: ['latin', 'latin-ext'], variable: '--font-sofia' });

export const metadata: Metadata = {
  title: { default: SITE_NAME, template: `%s · ${SITE_NAME}` },
  description:
    'Balıkesir Üniversitesi oyun geliştirme kampı ve Game Jam: başvuru, eğitim, takım, teslim ve arşiv.',
};

export const viewport: Viewport = {
  themeColor: '#0b0f2a',
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  // Her sayfa istek anında üretilir; yoksa CSP nonce'u betiklere işlenemez.
  await connection();
  return (
    <html lang="tr" className={`${sofia.variable} ${pixelify.variable}`}>
      <body className="min-h-dvh font-sans antialiased">{children}</body>
    </html>
  );
}
