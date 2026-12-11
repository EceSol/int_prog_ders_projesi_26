'use client';

import { recuseSchema } from '@gamejam/shared';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ConfirmButton } from '@/components/confirm-button';
import { TextArea } from '@/components/ui';
import { api } from '@/lib/api';

/** "Bu kişiyi tanıyorum": çıkar çatışması. Gerekçeyle atamadan çekilir; yerine başka biri atanır. */
export function RecuseForm({ eventId, assignmentId }: { eventId: string; assignmentId: string }) {
  const router = useRouter();
  const [reason, setReason] = useState('');
  const [fieldError, setFieldError] = useState<string>();

  return (
    <ConfirmButton
      label="Bu kişiyi tanıyorum"
      title="Atamadan çekil"
      tone="danger"
      confirmLabel="Atamadan çekil"
      pendingLabel="Çekiliyor"
      onConfirm={async () => {
        const parsed = recuseSchema.safeParse({ reason });
        if (!parsed.success) {
          const message = parsed.error.issues[0]?.message ?? 'Gerekçe yaz';
          setFieldError(message);
          return { ok: false, error: { code: 'VALIDATION_FAILED', message, fields: {} } } as const;
        }
        setFieldError(undefined);
        return api(`/events/${eventId}/assignments/${assignmentId}/recuse`, {
          method: 'POST',
          body: parsed.data,
        });
      }}
      onDone={() => {
        router.push(`/panel/${eventId}/secim/puanlama`);
        router.refresh();
      }}
    >
      <p>
        Adayı tanıyorsan ya da tarafsız değerlendiremeyeceksen atamadan çekil. Puanların ve notun silinir; bu
        başvuruyu bir daha sana atamayız. Yerine başka bir organizatör atanır.
      </p>
      <TextArea
        name="reason"
        label="Gerekçe"
        hint="En az 5 karakter. Gerekçe denetim kaydına yazılır."
        rows={3}
        value={reason}
        error={fieldError}
        onChange={(event) => setReason(event.target.value)}
      />
    </ConfirmButton>
  );
}
