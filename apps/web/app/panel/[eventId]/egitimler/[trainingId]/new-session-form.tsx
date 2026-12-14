'use client';

import { attendanceSessionInputSchema } from '@gamejam/shared';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button, Field, Notice } from '@/components/ui';
import { api } from '@/lib/api';
import { toLocalInput } from '@/lib/format';
import type { TrainingItem } from '@/lib/training-types';
import { useApiForm } from '@/lib/use-api-form';

/** Eğitime yoklama oturumu ekler: bir eğitimde sabah/öğleden sonra gibi birden çok oturum olabilir. */
export function NewSessionForm({ eventId, training }: { eventId: string; training: TrainingItem }) {
  const router = useRouter();
  const [formKey, setFormKey] = useState(0);
  return (
    <SessionFields
      key={formKey}
      eventId={eventId}
      training={training}
      onDone={() => {
        setFormKey((value) => value + 1);
        router.refresh();
      }}
    />
  );
}

function SessionFields({
  eventId,
  training,
  onDone,
}: {
  eventId: string;
  training: TrainingItem;
  onDone: () => void;
}) {
  const { onSubmit, pending, error, fields } = useApiForm({
    schema: attendanceSessionInputSchema,
    send: (body) => api(`/events/${eventId}/trainings/${training.id}/sessions`, { method: 'POST', body }),
    onSuccess: () => onDone(),
  });
  return (
    <form onSubmit={onSubmit} method="post" noValidate className="mt-5 grid gap-5">
      {error && <Notice tone="danger">{error.message}</Notice>}
      <Field name="title" label="Oturum adı" defaultValue="Ana oturum" error={fields.title} maxLength={160} />
      <div className="grid gap-5 sm:grid-cols-2">
        <Field
          name="startsAt"
          label="Başlangıç"
          type="datetime-local"
          hint="İstanbul saatiyle"
          defaultValue={toLocalInput(training.startsAt)}
          error={fields.startsAt}
        />
        <Field
          name="endsAt"
          label="Bitiş"
          type="datetime-local"
          defaultValue={toLocalInput(training.endsAt)}
          error={fields.endsAt}
        />
      </div>
      <div className="grid gap-5 sm:grid-cols-2">
        <Field
          name="lateAfterMinutes"
          label="Geç kalma payı (dakika)"
          type="number"
          inputMode="numeric"
          min={0}
          max={180}
          defaultValue={10}
          hint="Başlangıçtan bu kadar dakika sonra okutanlar “geç kaldı” sayılır."
          error={fields.lateAfterMinutes}
        />
        <Field
          name="qrRotationSeconds"
          label="QR yenilenme süresi (saniye)"
          type="number"
          inputMode="numeric"
          min={10}
          max={120}
          defaultValue={30}
          hint="Ekrandaki kod bu sürede bir değişir; fotoğrafı çekilen kod işe yaramaz."
          error={fields.qrRotationSeconds}
        />
      </div>
      <div>
        <Button type="submit" variant="quiet" pending={pending} pendingLabel="Ekleniyor">
          Oturum ekle
        </Button>
      </div>
    </form>
  );
}
