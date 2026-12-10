'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api } from './api';

/**
 * Listede bir kaydı bir basamak yukarı ya da aşağı taşır: etkinliğin bütün kayıtlarının yeni sırası API'ye gider.
 * Sıra sunucuda kaydedilir, ekran yenilenince herkes aynı sırayı görür.
 */
export function useReorder(path: string, ids: readonly string[]) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();

  async function move(index: number, by: -1 | 1) {
    const next = [...ids];
    const [item] = next.splice(index, 1);
    if (item === undefined) return;
    next.splice(index + by, 0, item);
    setPending(true);
    setError(undefined);
    const result = await api(path, { method: 'PUT', body: { ids: next } });
    setPending(false);
    if (result.ok) router.refresh();
    else setError(result.error.message);
  }

  return { move, pending, error };
}
