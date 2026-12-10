'use client';

import { useId } from 'react';
import { isHexColor } from '@/lib/theme';

/**
 * Renk kutusu: hem renk seçici hem #RRGGBB yazısı. Asıl değer yazıdır (formla giden o);
 * seçici yalnızca onu doldurur, bu yüzden seçici desteklemeyen tarayıcıda da renk yazılabilir.
 */
export function ColorField({
  name,
  label,
  value,
  onChange,
  hint,
  error,
}: {
  name: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  hint?: string;
  error?: string;
}) {
  const id = useId();
  const described = [hint && `${id}-ipucu`, error && `${id}-hata`].filter(Boolean).join(' ') || undefined;
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className="font-semibold">
        {label}
      </label>
      <div className="flex items-center gap-3">
        <input
          type="color"
          aria-label={`${label}, renk seçici`}
          value={isHexColor(value) ? value.toLowerCase() : '#000000'}
          onChange={(event) => onChange(event.target.value.toUpperCase())}
          className="size-12 shrink-0 rounded-control border border-field bg-surface p-1"
        />
        <input
          id={id}
          name={name}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          maxLength={7}
          spellCheck={false}
          autoComplete="off"
          aria-invalid={error ? true : undefined}
          aria-describedby={described}
          className="min-h-12 w-36 rounded-control border border-field bg-surface px-3.5 font-mono text-ink transition-colors duration-200 ease-calm hover:border-action aria-invalid:border-danger"
        />
      </div>
      {hint && (
        <p id={`${id}-ipucu`} className="text-[0.9375rem] text-ink-soft">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-hata`} role="alert" className="text-[0.9375rem] font-medium text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
