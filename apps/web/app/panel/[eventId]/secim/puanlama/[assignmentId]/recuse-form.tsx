'use client';

import { recuseSchema } from '@gamejam/shared';
import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { ConfirmButton } from '@/components/confirm-button';
import { TextArea } from '@/components/ui';
import { api } from '@/lib/api';

/**
 * "Bu kişiyi tanıyorum": çıkar çatışması. Gerekçeyle atamadan çekilir; uygun başka bir organizatör varsa
 * yerine o atanır. Yer gerçekten boş kaldıysa (`needsReviewer`) bu, çekilenin vardığı sayfada ayrıca söylenir;
 * başvuru artık değerlendirilmiyorsa ya da atamalar henüz açılmadıysa yalnızca "yerine atama yapılmadı" denir.
 */
export function RecuseForm({ eventId, assignmentId }: { eventId: string; assignmentId: string }) {
  const router = useRouter();
  const [reason, setReason] = useState('');
  const [fieldError, setFieldError] = useState<string>();
  const outcome = useRef<'replaced' | 'waiting' | 'none'>('replaced');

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
        const response = await api<{ replaced: boolean; needsReviewer: boolean }>(
          `/events/${eventId}/assignments/${assignmentId}/recuse`,
          { method: 'POST', body: parsed.data },
        );
        if (response.ok) {
          outcome.current = response.data.replaced
            ? 'replaced'
            : response.data.needsReviewer
              ? 'waiting'
              : 'none';
        }
        return response;
      }}
      onDone={() => {
        const query = { replaced: '', waiting: '?yerine=yok', none: '?yerine=yapilmadi' }[outcome.current];
        router.push(`/panel/${eventId}/secim/puanlama${query}`);
        router.refresh();
      }}
    >
      <p>
        Adayı tanıyorsan ya da tarafsız değerlendiremeyeceksen atamadan çekil. Puanların ve notun silinir; bu
        başvuruyu bir daha sana atamayız. Başvuru hâlâ değerlendiriliyorsa ve uygun başka bir organizatör
        varsa yerine o atanır; yer boş kalırsa bunu sana söyleriz.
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
