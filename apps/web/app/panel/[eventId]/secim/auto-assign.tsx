'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ConfirmButton } from '@/components/confirm-button';
import { Notice } from '@/components/ui';
import { api } from '@/lib/api';

interface Result {
  assigned: number;
  applications: number;
  unfilled: number;
}

export function AutoAssign({
  eventId,
  disabled,
  required,
}: {
  eventId: string;
  disabled: boolean;
  required: number;
}) {
  const router = useRouter();
  const [result, setResult] = useState<Result>();

  return (
    <div className="grid justify-items-start gap-3">
      <ConfirmButton
        label="Otomatik ata"
        title="Değerlendiricileri otomatik ata"
        confirmLabel="Ata"
        pendingLabel="Atanıyor"
        disabled={disabled}
        onConfirm={async () => {
          const response = await api<Result>(`/events/${eventId}/assignments/auto`, {
            method: 'POST',
            body: {},
          });
          if (response.ok) setResult(response.data);
          return response;
        }}
        onDone={() => router.refresh()}
      >
        <p>
          Atama bekleyen her başvuruya {required} organizatör atanır; iş en az yüklü olana verilir.
          Doğrulanmış başvurular “Değerlendirmede” durumuna geçer ve bu geri alınmaz.
        </p>
      </ConfirmButton>
      {result && (
        <Notice tone="success">
          {result.assigned === 0
            ? 'Yeni atama gerekmedi.'
            : `${result.applications} başvuruya toplam ${result.assigned} atama yapıldı.`}
          {result.unfilled > 0 &&
            ` ${result.unfilled} atama yapılamadı: bu başvurular için yeterli organizatör yok.`}
        </Notice>
      )}
    </div>
  );
}
