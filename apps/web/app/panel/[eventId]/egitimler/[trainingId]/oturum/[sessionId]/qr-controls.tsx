'use client';

import { openQrSchema } from '@gamejam/shared';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ConfirmButton } from '@/components/confirm-button';
import { Button, buttonClass, Field, Notice } from '@/components/ui';
import { api } from '@/lib/api';
import { formatTime } from '@/lib/format';
import { useApiForm } from '@/lib/use-api-form';

/** Yoklamayı (QR kodunu) açıp kapatır. Kapalıyken hiçbir QR kodu kabul edilmez. */
export function QrControls({
  eventId,
  trainingId,
  sessionId,
  qrOpen,
  qrOpenUntil,
  canChange,
}: {
  eventId: string;
  trainingId: string;
  sessionId: string;
  qrOpen: boolean;
  qrOpenUntil: string | null;
  canChange: boolean;
}) {
  const router = useRouter();
  const base = `/events/${eventId}/attendance/sessions/${sessionId}`;
  const { onSubmit, pending, error, fields } = useApiForm({
    schema: openQrSchema,
    send: (body) => api(`${base}/qr/open`, { method: 'POST', body }),
    onSuccess: () => {
      router.refresh();
    },
  });

  if (qrOpen) {
    return (
      <div className="grid gap-4">
        <p>
          <strong>QR açık</strong>
          {qrOpenUntil && (
            <>
              {' '}
              · <time dateTime={qrOpenUntil}>{formatTime(qrOpenUntil)}</time>’e kadar
            </>
          )}
          . Katılımcılar ekrandaki kodu okutunca yoklamaları alınır.
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <Link
            href={`/panel/${eventId}/egitimler/${trainingId}/oturum/${sessionId}/qr`}
            target="_blank"
            rel="noopener"
            className={buttonClass('primary')}
          >
            QR ekranını aç (yeni sekme)
          </Link>
          {canChange && (
            <ConfirmButton
              label="QR’ı kapat"
              title="Yoklama kapatılsın mı?"
              confirmLabel="Evet, kapat"
              pendingLabel="Kapatılıyor"
              tone="danger"
              onConfirm={() => api(`${base}/qr/close`, { method: 'POST', body: {} })}
              onDone={() => router.refresh()}
            >
              Kapatınca okutulan hiçbir kod kabul edilmez. Daha sonra yeniden açabilirsin. Alınmış yoklamalar
              silinmez.
            </ConfirmButton>
          )}
        </div>
      </div>
    );
  }

  if (!canChange) return <p className="text-ink-soft">QR şu an kapalı.</p>;
  return (
    <form onSubmit={onSubmit} method="post" noValidate className="grid max-w-sm gap-4">
      <p className="text-ink-soft">
        QR şu an kapalı. Açınca ekranda yenilenen bir kod görünür; süre bitince kod kendiliğinden geçersiz
        olur.
      </p>
      {error && <Notice tone="danger">{error.message}</Notice>}
      <Field
        name="minutes"
        label="Kaç dakika açık kalsın?"
        type="number"
        inputMode="numeric"
        min={1}
        max={240}
        defaultValue={15}
        error={fields.minutes}
      />
      <div>
        <Button type="submit" pending={pending} pendingLabel="Açılıyor">
          QR’ı aç
        </Button>
      </div>
    </form>
  );
}
