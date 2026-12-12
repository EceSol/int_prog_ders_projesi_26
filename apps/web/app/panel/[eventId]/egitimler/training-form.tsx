'use client';

import { trainingInputSchema } from '@gamejam/shared';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button, Field, Notice, TextArea } from '@/components/ui';
import { api } from '@/lib/api';
import { toLocalInput } from '@/lib/format';
import type { TrainingItem } from '@/lib/training-types';
import { useApiForm } from '@/lib/use-api-form';

/** Yeni eğitim (training verilmezse) ya da var olan eğitimin bilgileri. Saatler İstanbul saatiyle yazılır. */
export function TrainingForm({ eventId, training }: { eventId: string; training?: TrainingItem }) {
  const router = useRouter();
  const [saved, setSaved] = useState(false);
  const { onSubmit, pending, error, fields } = useApiForm({
    schema: trainingInputSchema,
    send: (body) => {
      setSaved(false);
      return training
        ? api<{ id: string }>(`/events/${eventId}/trainings/${training.id}`, { method: 'PATCH', body })
        : api<{ id: string }>(`/events/${eventId}/trainings`, { method: 'POST', body });
    },
    onSuccess: (data) => {
      if (!training) {
        router.push(`/panel/${eventId}/egitimler/${data.id}`);
        return true; // Sayfa değişirken form kilitli kalır.
      }
      setSaved(true);
      router.refresh();
    },
  });

  return (
    <form onSubmit={onSubmit} method="post" noValidate className="grid gap-5">
      {error && <Notice tone="danger">{error.message}</Notice>}
      {saved && <Notice tone="success">Kaydedildi.</Notice>}
      <Field
        name="title"
        label="Başlık"
        defaultValue={training?.title}
        error={fields.title}
        maxLength={160}
        autoComplete="off"
      />
      <div className="grid gap-5 sm:grid-cols-2">
        <Field
          name="startsAt"
          label="Başlangıç"
          type="datetime-local"
          hint="İstanbul saatiyle"
          defaultValue={training ? toLocalInput(training.startsAt) : undefined}
          error={fields.startsAt}
        />
        <Field
          name="endsAt"
          label="Bitiş"
          type="datetime-local"
          defaultValue={training ? toLocalInput(training.endsAt) : undefined}
          error={fields.endsAt}
        />
      </div>
      <Field
        name="location"
        label="Yer"
        defaultValue={training?.location}
        hint="Salon, laboratuvar ya da çevrim içi bağlantı bilgisi. Boş bırakılabilir."
        error={fields.location}
        maxLength={200}
        autoComplete="off"
      />
      <TextArea
        name="description"
        label="Açıklama"
        defaultValue={training?.description}
        hint="Eğitimin konusu ve katılımcıların önceden hazırlaması gerekenler. Boş bırakılabilir."
        error={fields.description}
        maxLength={5000}
      />
      {training && (
        <p className="text-ink-soft">
          Saat ya da yer değişirse katılımcılara ve eğitimin ekibine e-posta gider.
        </p>
      )}
      <div>
        <Button type="submit" pending={pending} pendingLabel="Kaydediliyor">
          {training ? 'Değişiklikleri kaydet' : 'Eğitimi ekle'}
        </Button>
      </div>
    </form>
  );
}
