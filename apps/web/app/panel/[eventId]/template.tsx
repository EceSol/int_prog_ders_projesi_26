import type { ReactNode } from 'react';

/** Paneldeki bölümler arasında geçerken yalnızca içerik alanı yumuşakça yenilenir; menü yerinde kalır. */
export default function EventTemplate({ children }: { children: ReactNode }) {
  return <div className="page-enter">{children}</div>;
}
