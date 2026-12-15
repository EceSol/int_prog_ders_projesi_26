'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { EventNavItem } from '@/lib/event-nav';
import { Icon } from '@/components/sprites';

/**
 * Masaüstünde sol sütun. Telefonda bölümler yana kayan sekmeler yerine açılır bir listede: hepsi ekranda görünür,
 * kaydırarak aranmaz. Aynı anda yalnızca biri görüntülenir (öteki display:none), klavye tek menüyle karşılaşır.
 * Bölüm değişince liste kendiliğinden kapanır (details her adreste yeniden kurulur). Bulunulan bölüm aria-current ile.
 */
export function EventNav({ base, items }: { base: string; items: readonly EventNavItem[] }) {
  // Adresteki kimlik büyük harfle de yazılmış olabilir; API'nin döndürdüğü kimlik hep küçük harftir.
  const pathname = usePathname().toLowerCase();
  const links = items.map(({ segment, label }) => {
    const href = segment ? `${base}/${segment}` : base;
    const current = segment ? pathname === href || pathname.startsWith(`${href}/`) : pathname === base;
    return { segment, label, href, current };
  });
  const active = links.find((link) => link.current);
  const list = (
    <ul className="grid gap-1">
      {links.map(({ segment, label, href, current }) => (
        <li key={segment}>
          <Link
            href={href}
            aria-current={current ? 'page' : undefined}
            className="group/link flex min-h-11 items-center gap-3 px-3 py-2 font-semibold text-ink-soft transition-colors duration-200 ease-calm hover:bg-surface hover:text-ink aria-[current=page]:bg-surface aria-[current=page]:text-ink"
          >
            <span aria-hidden="true" className="size-2 shrink-0 group-aria-[current=page]/link:bg-action" />
            {label}
          </Link>
        </li>
      ))}
    </ul>
  );
  return (
    <nav aria-label="Etkinlik bölümleri" className="mt-4">
      <details key={pathname} className="group/menu pixel-frame bg-surface [--frame:var(--line)] lg:hidden">
        <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-4 font-semibold [&::-webkit-details-marker]:hidden">
          <span>
            <span className="font-pixel text-sm tracking-wider text-ink-soft uppercase">Bölüm · </span>
            {active?.label ?? 'Seç'}
          </span>
          <span
            aria-hidden="true"
            className="font-pixel transition-transform duration-200 group-open/menu:rotate-180"
          >
            <Icon name="caret" />
          </span>
        </summary>
        <div className="border-t-2 border-line p-2">{list}</div>
      </details>
      <div className="max-lg:hidden">{list}</div>
    </nav>
  );
}
