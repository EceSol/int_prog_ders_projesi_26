import type { ReactNode } from 'react';

/** Geniş tablolar telefonda sayfayı taşırmaz, kendi içinde yana kayar. */
export function TableScroll({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div
      role="region"
      aria-label={label}
      tabIndex={0}
      className="overflow-x-auto rounded-control border border-line"
    >
      {children}
    </div>
  );
}

export const th = 'px-3 py-2.5 text-left text-[0.9375rem] font-semibold text-ink-soft whitespace-nowrap';
export const td = 'px-3 py-2.5 align-top';
