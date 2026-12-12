'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ConfirmButton } from '@/components/confirm-button';
import { TextArea } from '@/components/ui';
import { api } from '@/lib/api';

/** Geri çekme geri alınamaz: onay penceresi sonucu açıkça söyler. */
export function WithdrawButton({ eventId, isDraft }: { eventId: string; isDraft: boolean }) {
  const router = useRouter();
  const [reason, setReason] = useState('');
  return (
    <ConfirmButton
      label="Başvurumu geri çek"
      tone="danger"
      title="Başvurun geri çekilsin mi?"
      confirmLabel="Geri çek"
      pendingLabel="Geri çekiliyor"
      onConfirm={() =>
        api(`/applicant/events/${eventId}/application/withdraw`, { method: 'POST', body: { reason } })
      }
      onDone={() => router.refresh()}
    >
      <p>
        {isDraft ? 'Taslağın kapanır.' : 'Başvurun değerlendirmeden çıkar.'} Bu işlem geri alınamaz ve bu
        etkinlik için yeniden başvuru yapamazsın.
      </p>
      <TextArea
        name="reason"
        label="Nedenini yazmak ister misin? (isteğe bağlı)"
        rows={3}
        maxLength={500}
        value={reason}
        onChange={(event) => setReason(event.target.value)}
      />
    </ConfirmButton>
  );
}
