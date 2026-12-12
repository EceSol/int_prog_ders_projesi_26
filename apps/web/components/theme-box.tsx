'use client';

import type { ThemeTokens } from '@gamejam/shared';
import { type ReactNode, useRef } from 'react';
import { useThemeVariables } from '@/lib/use-theme-variables';

/**
 * Etkinlik temasının kök öğesi: renk ve yazı tipi değişkenleri bu öğeye yazılır, içindeki her şey onları kullanır.
 * Değişkenler hem sunucunun <style nonce> kuralıyla (ilk boyama) hem de tarayıcıda CSSOM ile gelir;
 * ikincisi <Link> ile istemci geçişinde de çalışır (bkz. useThemeVariables).
 */
export function ThemeBox({
  id,
  tokens,
  className,
  children,
}: {
  id: string;
  tokens: Pick<ThemeTokens, 'primary' | 'accent' | 'background' | 'font'>;
  className?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const { primary, accent, background, font } = tokens;
  useThemeVariables(ref, { primary, accent, background, font });
  return (
    <div ref={ref} id={id} data-site="" className={className}>
      {children}
    </div>
  );
}
