import Link from 'next/link';
import type { ReactNode } from 'react';
import { SkyBand, Wordmark } from '@/components/brand';
import { Cactus, Dino } from '@/components/sprites';

/**
 * Giriş ve hesap sayfaları: geniş ekranda solda gece göğü ve ufukta bekleyen dinozor, sağda form.
 * Dar ekranda gök ince bir şeride iner, form hemen başlar.
 */
export default function AccountLayout({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <div className="sky sticky top-0 hidden h-dvh flex-col overflow-hidden lg:flex">
        <Link href="/" className="mx-12 mt-10 self-start outline-offset-4 xl:mx-16">
          <Wordmark className="text-lg" />
        </Link>
        <p className="mx-12 mt-auto max-w-sm font-pixel text-4xl leading-tight xl:mx-16 xl:text-5xl">
          Kamp, takım, oyun. Hepsi burada.
        </p>
        <div
          aria-hidden="true"
          className="horizon ground-pebbles mt-12 flex items-end gap-14 bg-bottom px-12 xl:px-16"
        >
          <Dino running className="dino-arrive h-28 w-auto" />
          <Cactus className="h-16 w-auto text-orange" />
          <Cactus className="h-12 w-auto text-mist/50" />
        </div>
        <div className="h-16" />
      </div>
      <SkyBand className="lg:hidden" />
      <div className="flex flex-col px-5 py-8 sm:px-10 lg:min-h-dvh lg:px-16 lg:py-12 xl:px-24">
        <Link href="/" className="self-start font-pixel text-ink-soft hover:text-action-strong lg:hidden">
          ← Ana sayfa
        </Link>
        <main className="mt-10 w-full max-w-md lg:my-auto lg:py-12">{children}</main>
      </div>
    </div>
  );
}
