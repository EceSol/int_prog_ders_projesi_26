import type { ReactNode } from 'react';
import { CarpetBand } from './carpet';

/** Bulunamadı ve hata sayfalarının ortak düzeni. */
export function MessagePage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <>
      <CarpetBand id="mesaj-bordur" />
      <main className="mx-auto grid max-w-2xl justify-items-start gap-5 px-5 py-16 sm:px-8">
        <h1 className="text-4xl font-bold tracking-tight">{title}</h1>
        {children}
      </main>
    </>
  );
}
