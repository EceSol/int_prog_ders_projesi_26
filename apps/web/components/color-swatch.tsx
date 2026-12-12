'use client';

import { useLayoutEffect, useRef } from 'react';

/**
 * Renkli küçük kutu. Rengi satır içi style özniteliğiyle vermek üretimdeki CSP'ye takılır;
 * tarayıcı API'siyle (CSSOM) yazılan stil takılmaz ve istemci geçişinde de çalışır.
 */
export function ColorSwatch({ color, className }: { color: string; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    ref.current?.style.setProperty('background-color', color);
  }, [color]);
  return <span ref={ref} aria-hidden="true" className={className} />;
}
