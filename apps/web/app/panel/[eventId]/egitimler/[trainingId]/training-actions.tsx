'use client';

import { cancelTrainingSchema } from '@gamejam/shared';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ConfirmButton } from '@/components/confirm-button';
import { TextArea } from '@/components/ui';
import { api } from '@/lib/api';
import type { TrainingItem } from '@/lib/training-types';
import { sendValidated } from '@/lib/validate';

/** Organizatörün eğitim üzerindeki geri alınamaz işlemleri. */
export function TrainingActions({
  eventId,
  training,
  canComplete,
}: {
  eventId: string;
  training: TrainingItem;
  canComplete: boolean;
}) {
  const router = useRouter();
  const [reason, setReason] = useState('');
  const base = `/events/${eventId}/trainings/${training.id}`;

  return (
    <div className="flex flex-wrap gap-3">
      {canComplete && (
        <ConfirmButton
          label="Eğitimi tamamla"
          title="Eğitim yapıldı mı?"
          confirmLabel="Evet, tamamlandı"
          pendingLabel="Kaydediliyor"
          onConfirm={() => api(`${base}/complete`, { method: 'POST', body: {} })}
          onDone={() => router.refresh()}
        >
          Eğitim “tamamlandı” olur ve bilgileri değiştirilemez. Katılımcılar değerlendirme yapabilir. Bu işlem
          geri alınamaz.
        </ConfirmButton>
      )}
      <ConfirmButton
        label="Eğitimi iptal et"
        title="Eğitimi iptal etmek istiyor musun?"
        confirmLabel="Evet, iptal et"
        pendingLabel="İptal ediliyor"
        tone="danger"
        onConfirm={() =>
          sendValidated(cancelTrainingSchema, { reason }, (body) =>
            api(`${base}/cancel`, { method: 'POST', body }),
          )
        }
        onDone={() => {
          setReason('');
          router.refresh();
        }}
      >
        <p>
          Katılımcılara ve eğitimin ekibine iptal e-postası gider. İptal geri alınamaz; yoklama ve hakediş
          kayıtları silinmez.
        </p>
        <TextArea
          name="reason"
          label="İptal gerekçesi"
          rows={3}
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          hint="E-postada ve denetim kaydında görünür."
        />
      </ConfirmButton>
    </div>
  );
}
