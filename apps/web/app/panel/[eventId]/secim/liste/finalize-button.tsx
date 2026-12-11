'use client';

import type { ApplicationStatus } from '@gamejam/shared';
import { finalizeListSchema } from '@gamejam/shared';
import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { ConfirmButton } from '@/components/confirm-button';
import { Button, Notice, TextArea } from '@/components/ui';
import { api } from '@/lib/api';
import { APPLICATION_STATUS_LABELS } from '@/lib/labels';

interface SkippedChange {
  applicationNumber: number;
  from: ApplicationStatus;
  to: ApplicationStatus;
  reason: string;
}

interface Result {
  applied: number;
  skipped: SkippedChange[];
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
  const latest = useRef<Result>(undefined);

  return (
    <div className="grid justify-items-start gap-3">
      <ConfirmButton
        label="Listeyi kesinleştir"
        title={`Sürüm ${version} kesinleştirilsin mi?`}
        confirmLabel="Kesinleştir"
        pendingLabel="Kesinleştiriliyor"
        disabled={result !== undefined}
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
          if (response.ok) {
            latest.current = response.data;
            setResult(response.data);
          }
          return response;
        }}
        // Atlanan durum değişikliği varsa sayfa yenilenmez: düğme kaybolacağı için rapor da kaybolurdu.
        // Kişi raporu okuyup onaylayınca yenilenir.
        onDone={() => {
          if (latest.current && latest.current.skipped.length === 0) router.refresh();
        }}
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
      {result && result.skipped.length === 0 && (
        <Notice tone="success">{result.applied} başvurunun durumu güncellendi.</Notice>
      )}
      {result && result.skipped.length > 0 && (
        <div className="grid max-w-prose justify-items-start gap-3">
          <Notice tone="danger">
            <p className="font-semibold">
              Liste kesinleşti. {result.applied} başvurunun durumu güncellendi, {result.skipped.length}{' '}
              başvurunun durumu değişmedi:
            </p>
            <ul className="mt-2 grid list-disc gap-1 pl-5">
              {result.skipped.map((item) => (
                <li key={item.applicationNumber}>
                  Başvuru {item.applicationNumber}: {APPLICATION_STATUS_LABELS[item.from]} →{' '}
                  {APPLICATION_STATUS_LABELS[item.to]} yapılmadı. {item.reason}
                </li>
              ))}
            </ul>
            <p className="mt-2">Bu başvuruların durumunu gerekirse başvuru kayıtlarından elle düzelt.</p>
          </Notice>
          <Button type="button" onClick={() => router.refresh()}>
            Okudum, kesin listeyi göster
          </Button>
        </div>
      )}
    </div>
  );
}
