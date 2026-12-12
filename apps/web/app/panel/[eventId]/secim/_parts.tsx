import type { ReactNode } from 'react';

/** Geniş tablo: telefonda sayfa değil tablo yana kayar; klavyeyle de kaydırılabilsin diye odak alır. */
export function DataTable({
  label,
  minWidth = 'min-w-[38rem]',
  children,
}: {
  label: string;
  minWidth?: string;
  children: ReactNode;
}) {
  return (
    <div
      role="region"
      aria-label={label}
      tabIndex={0}
      className="relative overflow-x-auto rounded-control border border-line bg-surface"
    >
      <table className={`w-full ${minWidth} border-collapse text-left`}>
        <caption className="sr-only">{label}</caption>
        {children}
      </table>
    </div>
  );
}

export const th = 'border-b border-line px-4 py-3 text-[0.9375rem] font-semibold text-ink-soft';
export const td = 'border-b border-line px-4 py-3 align-top last:border-b-0';

const BADGE = {
  plain: 'border border-line text-ink-soft',
  success: 'bg-success-ground text-ink',
  danger: 'bg-danger-ground text-danger',
};

/** Durum her zaman yazıyla da söylenir; renk yalnızca destekler. */
export function Badge({ tone = 'plain', children }: { tone?: keyof typeof BADGE; children: ReactNode }) {
  return (
    <span className={`inline-block rounded-control px-2 py-0.5 text-[0.875rem] font-semibold ${BADGE[tone]}`}>
      {children}
    </span>
  );
}

export function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-control border border-line bg-surface p-4">
      <dt className="text-[0.9375rem] text-ink-soft">{label}</dt>
      <dd className="mt-1 text-3xl font-bold">{value}</dd>
    </div>
  );
}

/** Arşivdeki etkinlikte değiştiren düğmelerin yerine geçen kısa not. */
export function ArchivedNote({ children }: { children?: ReactNode }) {
  return (
    <p className="max-w-prose rounded-control bg-surface px-4 py-3 text-ink-soft">
      {children ?? 'Etkinlik arşivde: kayıtlar yalnızca okunur, değişiklik yapılamaz.'}
    </p>
  );
}
