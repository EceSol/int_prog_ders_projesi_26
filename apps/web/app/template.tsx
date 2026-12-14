import type { ReactNode } from 'react';

/** Her sayfa geçişinde yeni içerik kısa bir kaymayla belirir (globals.css: page-enter). */
export default function RootTemplate({ children }: { children: ReactNode }) {
  return <div className="page-enter">{children}</div>;
}
