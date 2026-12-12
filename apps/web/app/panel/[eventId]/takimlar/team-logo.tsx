'use client';

import { useState } from 'react';
import type { TeamLogo as TeamLogoData } from '@/lib/server-api';

const WAITING: Record<string, string> = {
  quarantined: 'Logo taranıyor; birazdan görünür.',
  rejected: 'Logo güvenlik taramasından geçemedi. Başka bir görsel yükle.',
  scan_failed: 'Logo taranamadı. Biraz sonra yeniden yükle.',
};

/**
 * Takım logosu. Dosya taranıp temiz çıkana kadar gösterilmez; durumu yazıyla söyler.
 * Etkinlik yayında değilse ya da görsel açılamazsa kırık resim yerine kısa bir not gösterilir.
 */
export function TeamLogo({ logo, name }: { logo: TeamLogoData | null; name: string }) {
  const [failed, setFailed] = useState(false);
  if (!logo) return null;
  if (logo.status !== 'clean') {
    return (
      <p className="text-[0.9375rem] text-ink-soft">
        {WAITING[logo.status ?? ''] ?? 'Logo henüz hazır değil.'}
      </p>
    );
  }
  if (failed) return <p className="text-[0.9375rem] text-ink-soft">Logo şu an görüntülenemiyor.</p>;
  return (
    <img
      src={`/api/public/files/${logo.fileId}`}
      alt={`${name} logosu`}
      width={64}
      height={64}
      onError={() => setFailed(true)}
      className="size-16 rounded-control border border-line bg-surface object-cover"
    />
  );
}
