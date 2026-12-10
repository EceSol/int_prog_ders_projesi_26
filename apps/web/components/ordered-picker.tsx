'use client';

import { useId, useState } from 'react';
import { Button } from './ui';

interface Option {
  value: string;
  label: string;
}

/**
 * Sıralı seçim: seçilenler görünme sırasıyla dizilir, yukarı/aşağı düğmeleriyle yeri değişir.
 * Sürükleme yok, çünkü klavyeyle ve ekran okuyucuyla da aynı işin yapılabilmesi gerekir.
 * Değer, formda virgülle ayrılmış tek bir gizli kutu olarak gider (şema bunu diziye çevirir).
 */
export function OrderedPicker({
  name,
  label,
  hint,
  error,
  options,
  initial,
  emptyText = 'Hiçbiri seçilmedi.',
  onChange,
}: {
  name: string;
  label: string;
  hint?: string;
  error?: string;
  options: readonly Option[];
  initial: readonly string[];
  emptyText?: string;
  /** Seçim ya da sıra değişince yeni liste (örn. canlı ön izleme için). */
  onChange?: (values: string[]) => void;
}) {
  const id = useId();
  const [selected, setSelected] = useState<string[]>(() =>
    initial.filter((value) => options.some((option) => option.value === value)),
  );
  const labelOf = (value: string) => options.find((option) => option.value === value)?.label ?? value;
  const rest = options.filter((option) => !selected.includes(option.value));

  const commit = (next: string[]) => {
    setSelected(next);
    onChange?.(next);
  };
  const move = (index: number, by: -1 | 1) => {
    const next = [...selected];
    const [item] = next.splice(index, 1);
    if (item === undefined) return;
    next.splice(index + by, 0, item);
    commit(next);
  };

  return (
    <div role="group" aria-labelledby={`${id}-etiket`} className="grid gap-2">
      <p id={`${id}-etiket`} className="font-semibold">
        {label}
      </p>
      <input type="hidden" name={name} value={selected.join(',')} />
      {selected.length === 0 ? (
        <p className="rounded-control border border-dashed border-line px-4 py-3 text-ink-soft">
          {emptyText}
        </p>
      ) : (
        <ol className="grid gap-2">
          {selected.map((value, index) => (
            <li
              key={value}
              className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-control border border-line px-3 py-2"
            >
              <span className="min-w-0 flex-1 font-medium">
                <span className="mr-2 text-ink-soft">{index + 1}.</span>
                {labelOf(value)}
              </span>
              <span className="flex gap-2">
                <Button
                  type="button"
                  variant="quiet"
                  className="px-3"
                  disabled={index === 0}
                  aria-label={`${labelOf(value)} öğesini yukarı taşı`}
                  onClick={() => move(index, -1)}
                >
                  Yukarı
                </Button>
                <Button
                  type="button"
                  variant="quiet"
                  className="px-3"
                  disabled={index === selected.length - 1}
                  aria-label={`${labelOf(value)} öğesini aşağı taşı`}
                  onClick={() => move(index, 1)}
                >
                  Aşağı
                </Button>
                <Button
                  type="button"
                  variant="quiet"
                  className="px-3"
                  aria-label={`${labelOf(value)} öğesini çıkar`}
                  onClick={() => commit(selected.filter((item) => item !== value))}
                >
                  Çıkar
                </Button>
              </span>
            </li>
          ))}
        </ol>
      )}
      {rest.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-ink-soft">Ekle:</span>
          {rest.map((option) => (
            <Button
              key={option.value}
              type="button"
              variant="quiet"
              className="px-3"
              onClick={() => commit([...selected, option.value])}
            >
              {option.label}
            </Button>
          ))}
        </div>
      )}
      {hint && <p className="text-[0.9375rem] text-ink-soft">{hint}</p>}
      {error && (
        <p role="alert" className="text-[0.9375rem] font-medium text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
