import type { ReactNode } from 'react';
import { SkyBand } from './brand';

/** Bulunamadı ve hata sayfalarının ortak düzeni. */
export function MessagePage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <>
      <SkyBand />
      <main className="mx-auto grid max-w-2xl justify-items-start gap-5 px-5 py-16 sm:px-8">
        <h1 className="font-pixel text-4xl">{title}</h1>
        {children}
      </main>
    </>
  );
}
