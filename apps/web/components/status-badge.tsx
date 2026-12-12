import type { ReactNode } from 'react';

const TONE = {
  neutral: 'border-line text-ink-soft',
  good: 'border-action text-action-strong',
  bad: 'border-danger text-danger',
} as const;

/** Durum etiketi: renk tek başına anlam taşımaz, her zaman yazı da vardır. */
export function StatusBadge({
  tone = 'neutral',
  children,
}: {
  tone?: keyof typeof TONE;
  children: ReactNode;
}) {
  return (
    <span
      className={`inline-block rounded-control border px-2 py-0.5 text-[0.875rem] font-semibold whitespace-nowrap ${TONE[tone]}`}
    >
      {children}
    </span>
  );
}
