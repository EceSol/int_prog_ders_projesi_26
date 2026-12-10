'use client';

import { createEventSchema } from '@gamejam/shared';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button, Field, Notice, Select } from '@/components/ui';
import { api } from '@/lib/api';
import { slugify } from '@/lib/slug';
import { useApiForm } from '@/lib/use-api-form';

export function CreateEventForm({
  defaultYear,
  sources,
}: {
  /** Son etkinliğin yılından bir fazlası; hiç etkinlik yoksa boş. */
  defaultYear: string;
  sources: { value: string; label: string }[];
}) {
  const router = useRouter();
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  // Kısa ad elle değiştirildiyse ad yazılırken ezilmez.
  const [slugEdited, setSlugEdited] = useState(false);

  const { onSubmit, pending, error, fields } = useApiForm({
    schema: createEventSchema,
    send: (body) => api<{ id: string }>('/events', { method: 'POST', body }),
    onSuccess: ({ id }) => {
      router.push(`/panel/${id}/ayarlar`);
      return true; // Başka sayfaya geçiliyor: form kilitli kalır, ikinci kez gönderilemez.
    },
  });

  return (
    <form onSubmit={onSubmit} method="post" noValidate className="grid max-w-2xl gap-5">
      <Field
        name="name"
        label="Etkinlik adı"
        value={name}
        onChange={(event) => {
          setName(event.target.value);
          if (!slugEdited) setSlug(slugify(event.target.value));
        }}
        error={fields.name}
        autoComplete="off"
      />
      <Field
        name="slug"
        label="Kısa ad"
        value={slug}
        onChange={(event) => {
          setSlug(event.target.value);
          setSlugEdited(true);
        }}
        error={fields.slug}
        autoComplete="off"
        spellCheck={false}
        hint={`Herkese açık adres: /etkinlik/${slug || 'kisa-ad'}. Yayınlandıktan sonra değişmez. Küçük harf, rakam ve tire.`}
      />
      <Field
        name="year"
        label="Yıl"
        defaultValue={defaultYear}
        error={fields.year}
        inputMode="numeric"
        autoComplete="off"
        className="sm:max-w-40"
      />
      <Select
        name="copyFromEventId"
        label="Başka etkinlikten kopyala"
        placeholder="Boş etkinlik, hiçbir şey kopyalanmasın"
        options={sources}
        error={fields.copyFromEventId}
        hint="Kurallar, kontenjanlar, tema, sık sorulan sorular ve sponsorlar kopyalanır. Tarihler kopyalanmaz: onları sen girersin."
        className="sm:max-w-96"
      />
      {error && <Notice tone="danger">{error.message}</Notice>}
      <div>
        <Button type="submit" pending={pending} pendingLabel="Oluşturuluyor">
          Etkinlik oluştur
        </Button>
      </div>
    </form>
  );
}
