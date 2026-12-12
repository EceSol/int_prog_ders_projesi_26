'use client';

import { updateEventSchema } from '@gamejam/shared';
import { SaveForm } from '@/components/save-form';
import { Field, TextArea } from '@/components/ui';
import { api } from '@/lib/api';
import type { SettingsOverview } from '@/lib/server-api';

export function EventInfoForm({ event, readOnly }: { event: SettingsOverview['event']; readOnly: boolean }) {
  // Kısa ad herkese açık adresin parçası: yayından sonra değişirse paylaşılan bağlantılar kırılır.
  const slugLocked = event.status !== 'draft';
  return (
    <SaveForm
      schema={updateEventSchema}
      readOnly={readOnly}
      resetKey={JSON.stringify(event)}
      send={(body) => api(`/events/${event.id}`, { method: 'PATCH', body })}
    >
      {(errors) => (
        <>
          <Field name="name" label="Etkinlik adı" defaultValue={event.name} error={errors.name} />
          <Field
            name="slug"
            label="Kısa ad"
            defaultValue={event.slug}
            error={errors.slug}
            disabled={slugLocked}
            autoComplete="off"
            hint={
              slugLocked
                ? 'Yayınlandıktan sonra değişmez, çünkü paylaşılan bağlantılar bozulur.'
                : `Herkese açık adres: /etkinlik/${event.slug}. Yayınlandıktan sonra değişmez.`
            }
          />
          <Field
            name="year"
            label="Yıl"
            defaultValue={String(event.year)}
            error={errors.year}
            inputMode="numeric"
            autoComplete="off"
            className="sm:max-w-40"
          />
          <Field name="location" label="Konum" defaultValue={event.location} error={errors.location} />
          <Field
            name="contactEmail"
            label="İletişim e-postası"
            type="email"
            inputMode="email"
            defaultValue={event.contactEmail ?? ''}
            error={errors.contactEmail}
            hint="Etkinlik sayfasında herkese görünür. Boş bırakabilirsin."
          />
          <TextArea
            name="description"
            label="Tanıtım metni"
            rows={6}
            defaultValue={event.description}
            error={errors.description}
            hint="Etkinlik sayfasının Hakkında bölümünde görünür."
          />
          <TextArea
            name="rules"
            label="Kurallar"
            rows={8}
            defaultValue={event.rules}
            error={errors.rules}
            hint="Katılım koşulları ve kurallar. Etkinlik sayfasında görünür."
          />
        </>
      )}
    </SaveForm>
  );
}
