'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

/** Bir bölümün alt sayfaları (örn. Ayarlar → Takvim, Kontenjan). İlk öğe bölümün kendisidir. */
export function SubNav({
  label,
  items,
}: {
  label: string;
  items: readonly { href: string; label: string }[];
}) {
  const pathname = usePathname().toLowerCase(); // Adresteki kimlik büyük harfle yazılmış olabilir.
  // Birden çok bağlantı eşleşirse en uzun (en özel) olan işaretlenir; ilk öğe yalnızca tam eşleşmede.
  const current = items
    .filter(({ href }, index) => pathname === href || (index > 0 && pathname.startsWith(`${href}/`)))
    .reduce<string | undefined>(
      (best, { href }) => (!best || href.length > best.length ? href : best),
      undefined,
    );
  return (
    <nav aria-label={label} className="mt-6 border-b border-line">
      <ul className="-mb-px flex gap-1 overflow-x-auto">
        {items.map((item) => (
          <li key={item.href} className="shrink-0">
            <Link
              href={item.href}
              aria-current={item.href === current ? 'page' : undefined}
              className="block border-b-2 border-transparent px-3 py-2.5 font-semibold whitespace-nowrap text-ink-soft transition-colors duration-200 ease-calm hover:text-ink aria-[current=page]:border-action aria-[current=page]:text-ink"
            >
              {item.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
