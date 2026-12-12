'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { api } from './api';

/**
 * Listede bir kaydı bir basamak yukarı ya da aşağı taşır: etkinliğin bütün kayıtlarının yeni sırası API'ye gider.
 * Sıra sunucuda kaydedilir, ekran yenilenince herkes aynı sırayı görür.
 *
 * `pending`, yalnızca istek sürerken değil yenilenmiş liste ekrana gelene kadar da doğrudur. Düğmeler daha erken
 * açılırsa ikinci taşıma hâlâ eski listeye göre bir sıra gönderir ve birincinin sonucunu geri alırdı.
 */
export function useReorder(path: string, ids: readonly string[]) {
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  // router.refresh() geçiş içinde çağrılınca yeni liste çizilene kadar isRefreshing true kalır.
  const [isRefreshing, startRefresh] = useTransition();
  const [error, setError] = useState<string>();

  async function move(index: number, by: -1 | 1) {
    const next = [...ids];
    const [item] = next.splice(index, 1);
    if (item === undefined) return;
    next.splice(index + by, 0, item);
    setSaving(true);
    setError(undefined);
    const result = await api(path, { method: 'PUT', body: { ids: next } });
    // İkisi aynı anda (tek çizimde) değişir: düğmeler arada hiç açılmaz.
    if (result.ok) startRefresh(() => router.refresh());
    else setError(result.error.message);
    setSaving(false);
  }

  return { move, pending: saving || isRefreshing, error };
}
