'use client';

import { actualMinutesSchema, adjustEarningSchema, formatKurus, payEarningSchema } from '@gamejam/shared';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { z } from 'zod';
import { ConfirmButton } from '@/components/confirm-button';
import { Button, Field, Notice, TextArea } from '@/components/ui';
import { api } from '@/lib/api';
import { formatDateTime, formatMinutes } from '@/lib/format';
import type { LedgerEntry } from '@/lib/training-types';
import { useApiForm } from '@/lib/use-api-form';
import { sendValidated } from '@/lib/validate';

/** Kutuya yazılan dakika: boş bırakılamaz, sayı olmalı, sonra API'nin kuralından geçer. */
const minutesText = z
  .string('Süreyi gir')
  .trim()
  .min(1, 'Süreyi gir')
  .transform((value) => Number(value))
  .pipe(actualMinutesSchema.shape.actualMinutes);

const actualForm = z.object({ actualMinutes: minutesText });
const approveForm = z.object({ approvedMinutes: minutesText });
const adjustForm = z.object({ newMinutes: minutesText, reason: adjustEarningSchema.shape.reason });

/**
 * Organizatörün hakediş satırındaki işlemleri. Sıra: gerçekleşen süre → onay → ödeme. Onaydan sonra satır
 * değişmez; süre farkı yalnızca gerekçeli düzeltmeyle eklenir.
 */
export function EarningActions({ eventId, entry }: { eventId: string; entry: LedgerEntry }) {
  const base = `/events/${eventId}/earnings/${entry.id}`;
  return (
    <div className="grid min-w-56 gap-3">
      {entry.status === 'pending' && (
        <>
          <ActualForm base={base} entry={entry} />
          {entry.actualMinutes !== null && (
            <ApproveButton key={entry.actualMinutes} base={base} entry={entry} />
          )}
        </>
      )}
      {entry.status === 'approved' && <PayButton base={base} entry={entry} />}
      {entry.status !== 'pending' && <AdjustButton key={entry.effectiveMinutes} base={base} entry={entry} />}
      {entry.adjustments.length > 0 && (
        <details>
          <summary className="font-semibold">Düzeltmeler ({entry.adjustments.length})</summary>
          <ul className="mt-2 grid gap-2 text-[0.9375rem]">
            {entry.adjustments.map((adjustment) => (
              <li key={adjustment.id}>
                {formatMinutes(adjustment.previousMinutes)} → {formatMinutes(adjustment.newMinutes)} ·{' '}
                {adjustment.deltaKurus > 0 ? '+' : ''}
                {formatKurus(adjustment.deltaKurus)}
                <br />
                <span className="text-ink-soft">
                  {adjustment.reason} · {adjustment.createdBy} ·{' '}
                  <time dateTime={adjustment.createdAt}>{formatDateTime(adjustment.createdAt)}</time>
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function ActualForm({ base, entry }: { base: string; entry: LedgerEntry }) {
  const router = useRouter();
  const { onSubmit, pending, error, fields } = useApiForm({
    schema: actualForm,
    send: (body) => api(`${base}/actual`, { method: 'POST', body }),
    onSuccess: () => {
      router.refresh();
    },
  });
  return (
    <form onSubmit={onSubmit} method="post" noValidate className="grid gap-2">
      {error && <Notice tone="danger">{error.message}</Notice>}
      <Field
        name="actualMinutes"
        label="Gerçekleşen süre (dakika)"
        type="number"
        inputMode="numeric"
        min={0}
        defaultValue={entry.actualMinutes ?? entry.plannedMinutes}
        hint={`Planlanan: ${formatMinutes(entry.plannedMinutes)}`}
        error={fields.actualMinutes}
      />
      <div>
        <Button type="submit" variant="quiet" pending={pending} pendingLabel="Kaydediliyor">
          Süreyi kaydet
        </Button>
      </div>
    </form>
  );
}

function ApproveButton({ base, entry }: { base: string; entry: LedgerEntry }) {
  const router = useRouter();
  const [minutes, setMinutes] = useState(String(entry.actualMinutes ?? ''));
  return (
    <div>
      <ConfirmButton
        label="Onayla"
        title={`${entry.userName} için hakediş onaylansın mı?`}
        confirmLabel="Evet, onayla"
        pendingLabel="Onaylanıyor"
        onConfirm={() =>
          sendValidated(approveForm, { approvedMinutes: minutes }, (body) =>
            api(`${base}/approve`, { method: 'POST', body }),
          )
        }
        onDone={() => router.refresh()}
      >
        <p>
          Onaylayınca süre, bugünkü saatlik ücret ve tutar satıra yazılır; tarife sonradan değişse de bu satır
          değişmez. Süre farkı olursa yalnızca gerekçeli düzeltme eklenebilir.
        </p>
        <Field
          name="approvedMinutes"
          label="Onaylanacak süre (dakika)"
          type="number"
          inputMode="numeric"
          min={0}
          value={minutes}
          onChange={(event) => setMinutes(event.target.value)}
          hint={`Gerçekleşen süre: ${formatMinutes(entry.actualMinutes)}`}
        />
      </ConfirmButton>
    </div>
  );
}

function PayButton({ base, entry }: { base: string; entry: LedgerEntry }) {
  const router = useRouter();
  const [paidAt, setPaidAt] = useState('');
  const [note, setNote] = useState('');
  return (
    <div>
      <ConfirmButton
        label="Ödendi olarak işaretle"
        title={`${entry.userName} için ödeme kaydedilsin mi?`}
        confirmLabel="Ödendi olarak işaretle"
        pendingLabel="Kaydediliyor"
        onConfirm={() =>
          sendValidated(payEarningSchema, { paidAt, note }, (body) =>
            api(`${base}/pay`, { method: 'POST', body }),
          )
        }
        onDone={() => {
          setPaidAt('');
          setNote('');
          router.refresh();
        }}
      >
        <p>
          Ödeme tarihi ve açıklaması kaydedilir. Tutar {formatKurus(entry.totalKurus)}. Ödemeden sonra da
          gerekçeli düzeltme eklenebilir.
        </p>
        <Field
          name="paidAt"
          label="Ödeme tarihi"
          type="date"
          value={paidAt}
          onChange={(event) => setPaidAt(event.target.value)}
        />
        <TextArea
          name="note"
          label="Açıklama"
          rows={2}
          value={note}
          onChange={(event) => setNote(event.target.value)}
          hint="Örneğin havale açıklaması ya da dekont numarası."
        />
      </ConfirmButton>
    </div>
  );
}

function AdjustButton({ base, entry }: { base: string; entry: LedgerEntry }) {
  const router = useRouter();
  const [minutes, setMinutes] = useState(String(entry.effectiveMinutes ?? ''));
  const [reason, setReason] = useState('');
  return (
    <div>
      <ConfirmButton
        label="Düzelt"
        title={`${entry.userName} için süre düzeltilsin mi?`}
        confirmLabel="Düzeltmeyi ekle"
        pendingLabel="Ekleniyor"
        onConfirm={() =>
          sendValidated(adjustForm, { newMinutes: minutes, reason }, (body) =>
            api(`${base}/adjust`, { method: 'POST', body }),
          )
        }
        onDone={() => {
          setReason('');
          router.refresh();
        }}
      >
        <p>
          Onaylı satır değişmez; fark ayrı bir düzeltme olarak, gerekçesiyle ve denetim kaydıyla eklenir.
          Fark, onay anındaki saatlik ücretle ({formatKurus(entry.hourlyRateKurus ?? 0)}) hesaplanır.
        </p>
        <Field
          name="newMinutes"
          label="Yeni süre (dakika)"
          type="number"
          inputMode="numeric"
          min={0}
          value={minutes}
          onChange={(event) => setMinutes(event.target.value)}
          hint={`Şu anki süre: ${formatMinutes(entry.effectiveMinutes)}`}
        />
        <TextArea
          name="reason"
          label="Gerekçe"
          rows={2}
          value={reason}
          onChange={(event) => setReason(event.target.value)}
        />
      </ConfirmButton>
    </div>
  );
}
