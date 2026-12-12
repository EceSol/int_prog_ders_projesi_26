'use client';

import { useRouter } from 'next/navigation';
import { ConfirmButton } from '@/components/confirm-button';
import { api } from '@/lib/api';

/** Bu sürümü herkese açık sayfada yayımlar; yayındaki başka sürümün yerini alır. */
export function PublishVersion({
  eventId,
  gameId,
  versionId,
  version,
  replacing,
}: {
  eventId: string;
  gameId: string;
  versionId: string;
  version: number;
  /** Oyun zaten yayındaysa yeni sürüm eskisinin yerini alır. */
  replacing: boolean;
}) {
  const router = useRouter();
  return (
    <ConfirmButton
      label={replacing ? 'Bu sürümü yayımla' : 'Yayımla'}
      title={`Sürüm ${version} herkese açık yayımlansın mı?`}
      confirmLabel="Yayımla"
      pendingLabel="Yayımlanıyor"
      onConfirm={() =>
        api(`/events/${eventId}/games/${gameId}/publish`, { method: 'POST', body: { versionId } })
      }
      onDone={() => router.refresh()}
    >
      <p>
        Oyun etkinliğin herkese açık oyunlar sayfasında görünür.
        {replacing && ' Yayındaki önceki sürümün yerini alır.'} Tarayıcıda oynanan oyun ayrı, kısıtlı bir
        kutuda çalışır. İstediğin zaman yayından kaldırabilirsin.
      </p>
    </ConfirmButton>
  );
}

export function UnpublishGame({ eventId, gameId }: { eventId: string; gameId: string }) {
  const router = useRouter();
  return (
    <ConfirmButton
      label="Yayından kaldır"
      tone="danger"
      title="Oyun yayından kaldırılsın mı?"
      confirmLabel="Yayından kaldır"
      pendingLabel="Kaldırılıyor"
      onConfirm={() => api(`/events/${eventId}/games/${gameId}/unpublish`, { method: 'POST', body: {} })}
      onDone={() => router.refresh()}
    >
      <p>
        Oyun herkese açık sayfadan ve oynatma adresinden hemen kalkar. Takımın kaydı ve sürümleri silinmez;
        sonra yeniden yayımlayabilirsin.
      </p>
    </ConfirmButton>
  );
}
