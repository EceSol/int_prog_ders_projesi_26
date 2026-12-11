'use client';

import { finalizeListSchema } from '@gamejam/shared';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ConfirmButton } from '@/components/confirm-button';
import { Notice, TextArea } from '@/components/ui';
import { api } from '@/lib/api';

interface Result {
  applied: number;
  skipped: { applicationNumber: number; from: string; to: string; reason: string }[];
  missingCount: number;
}

export function FinalizeButton({
  eventId,
  listId,
  version,
  missing,
}: {
  eventId: string;
  listId: string;
  version: number;
  /** Değerlendirmesi eksik kalan başvuru sayısı; varsa gerekçeyle zorlamak gerekir. */
  missing: number;
}) {
  const router = useRouter();
  const [reason, setReason] = useState('');
  const [fieldError, setFieldError] = useState<string>();
  const [result, setResult] = useState<Result>();

  return (
    <div className="grid justify-items-start gap-3">
      <ConfirmButton
        label="Listeyi kesinleştir"
        title={`Sürüm ${version} kesinleştirilsin mi?`}
        confirmLabel="Kesinleştir"
        pendingLabel="Kesinleştiriliyor"
        onConfirm={async () => {
          const parsed = finalizeListSchema.safeParse(
            missing > 0 ? { force: true, reason } : { force: false },
          );
          if (!parsed.success) {
            const message = parsed.error.issues[0]?.message ?? 'Gerekçe yaz';
            setFieldError(message);
            return { ok: false, error: { code: 'VALIDATION_FAILED', message, fields: {} } } as const;
          }
          setFieldError(undefined);
          const response = await api<Result>(`/events/${eventId}/selection-lists/${listId}/finalize`, {
            method: 'POST',
            body: parsed.data,
          });
          if (response.ok) setResult(response.data);
          return response;
        }}
        onDone={() => router.refresh()}
      >
        <p>
          Kesinleşen liste dondurulur; sonradan puanlar ya da ölçütler değişse de bu liste değişmez.
          Başvuruların durumları (Asil, Yedek, Reddedildi) listeye göre güncellenir. Değişiklik gerekirse
          yalnızca gerekçeli bir düzeltme sürümüyle yapılır.
        </p>
        {missing > 0 && (
          <>
            <Notice tone="danger">
              {missing} başvurunun değerlendirmesi eksik. Bu başvurular listede yok ve durumları değişmez.
            </Notice>
            <TextArea
              name="reason"
              label="Eksik değerlendirmeyle kesinleştirme gerekçesi"
              rows={3}
              value={reason}
              error={fieldError}
              onChange={(event) => setReason(event.target.value)}
            />
          </>
        )}
      </ConfirmButton>
      {result && (
        <Notice tone="success">
          {result.applied} başvurunun durumu güncellendi.
          {result.skipped.length > 0 &&
            ` ${result.skipped.length} başvuru, durumu uygun olmadığı için değişmedi: ${result.skipped
              .map((item) => item.applicationNumber)
              .join(', ')}.`}
        </Notice>
      )}
    </div>
  );
}
