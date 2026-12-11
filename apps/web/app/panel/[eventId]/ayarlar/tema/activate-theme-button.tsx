'use client';

import { useRouter } from 'next/navigation';
import { ConfirmButton } from '@/components/confirm-button';
import { api } from '@/lib/api';

/** Eski sürüme dönmek sürümü silmez ya da değiştirmez; yalnızca hangisinin geçerli olduğunu değiştirir. */
export function ActivateThemeButton({
  eventId,
  themeId,
  version,
}: {
  eventId: string;
  themeId: string;
  version: number;
}) {
  const router = useRouter();
  return (
    <ConfirmButton
      label="Bu sürüme dön"
      title={`Sürüm ${version} etkinleştirilsin mi?`}
      confirmLabel="Etkinleştir"
      pendingLabel="Etkinleştiriliyor"
      tone="primary"
      onConfirm={() => api(`/events/${eventId}/themes/${themeId}/activate`, { method: 'POST', body: {} })}
      onDone={() => router.refresh()}
    >
      <p>Etkinlik sayfası bu sürümün renk, yazı tipi ve yerleşimine döner.</p>
      <p>Hiçbir sürüm silinmez; istediğin zaman başka bir sürüme geçebilirsin.</p>
    </ConfirmButton>
  );
}
