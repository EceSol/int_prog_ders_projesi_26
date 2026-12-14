import Link from 'next/link';
import type { ReactNode } from 'react';
import { SITE_NAME } from '@/lib/site';
import { Cactus, Dino, PixelMark } from './sprites';

/** Marka yazısı: Teknokent'in renkli piksel kareleri ve sitenin adı, piksel yazıyla. */
export function Wordmark({ className = '' }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2.5 font-pixel tracking-wide ${className}`}>
      <PixelMark className="size-5 shrink-0" />
      <span>{SITE_NAME}</span>
    </span>
  );
}

/**
 * Gece çubuğu: panelin ve başvuru sayfalarının üst kenarı. Alt kenarı turkuaz ufuk çizgisidir.
 * Odak çizgisi yazı rengini alır (globals.css: .sky), gece zemininde görünür kalır.
 */
export function NightBar({
  home,
  wide = false,
  children,
}: {
  home: string;
  wide?: boolean;
  children?: ReactNode;
}) {
  return (
    <header className="sky border-b-4 border-turquoise">
      <div
        className={`mx-auto flex flex-wrap items-center gap-x-6 gap-y-1 px-5 py-3 sm:px-8 ${wide ? 'max-w-6xl' : 'max-w-4xl'}`}
      >
        <Link href={home} className="mr-auto min-h-11 content-center outline-offset-4">
          <Wordmark />
        </Link>
        {children}
      </div>
    </header>
  );
}

/** İnce gece şeridi: ufuk çizgisinde duran dinozor ve önündeki engel. Mesaj ve oyun sayfalarının üstünde durur. */
export function SkyBand({ className = '' }: { className?: string }) {
  return (
    <div aria-hidden="true" className={`sky ${className}`}>
      <div className="horizon ground-pebbles mx-auto flex h-20 max-w-6xl items-end gap-10 bg-bottom px-5 sm:px-8">
        <Dino className="h-12 w-auto" />
        <Cactus className="h-9 w-auto text-orange" />
        <Cactus className="ml-auto h-7 w-auto text-mist/50" />
      </div>
      <div className="h-3" />
    </div>
  );
}
