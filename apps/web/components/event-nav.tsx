'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { EventNavItem } from '@/lib/event-nav';

/** Masaüstünde sol sütun, telefonda yana kayan sekmeler. Bulunulan bölüm aria-current ile işaretlenir. */
export function EventNav({ base, items }: { base: string; items: readonly EventNavItem[] }) {
  // Adresteki kimlik büyük harfle de yazılmış olabilir; API'nin döndürdüğü kimlik hep küçük harftir.
  const pathname = usePathname().toLowerCase();
  return (
    <nav aria-label="Etkinlik bölümleri" className="-mx-5 mt-4 sm:-mx-8 lg:mx-0">
      <ul className="flex gap-1 overflow-x-auto px-5 pb-1 sm:px-8 lg:flex-col lg:overflow-visible lg:px-0">
        {items.map(({ segment, label }) => {
          const href = segment ? `${base}/${segment}` : base;
          const current = segment ? pathname === href || pathname.startsWith(`${href}/`) : pathname === base;
          return (
            <li key={segment} className="shrink-0">
              <Link
                href={href}
                aria-current={current ? 'page' : undefined}
                className="block border-l-4 border-transparent px-3 py-2 font-semibold whitespace-nowrap text-ink-soft transition-colors duration-200 ease-calm hover:text-ink aria-[current=page]:border-action aria-[current=page]:bg-surface aria-[current=page]:text-ink max-lg:border-b-4 max-lg:border-l-0"
              >
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
