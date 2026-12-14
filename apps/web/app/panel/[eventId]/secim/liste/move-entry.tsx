'use client';

import { moveEntrySchema, OUTCOME_LABELS } from '@gamejam/shared';
import { useRouter } from 'next/navigation';
import { useRef } from 'react';
import { Button, Notice, Select, TextArea } from '@/components/ui';
import { api } from '@/lib/api';
import type { Outcome } from '@/lib/selection';
import { useApiForm } from '@/lib/use-api-form';

const OUTCOMES: Outcome[] = ['selected', 'waitlisted', 'rejected'];

/** Taslak listede bir adayı asil / yedek / ret arasında elle taşır. Gerekçe zorunlu, kayıt "elle" işaretlenir. */
export function MoveEntry({
  eventId,
  listId,
  entryId,
  current,
  name,
}: {
  eventId: string;
  listId: string;
  entryId: string;
  current: Outcome;
  name: string;
}) {
  const router = useRouter();
  const details = useRef<HTMLDetailsElement>(null);
  const { onSubmit, pending, error, fields } = useApiForm({
    schema: moveEntrySchema,
    send: (body) =>
      api(`/events/${eventId}/selection-lists/${listId}/entries/${entryId}`, { method: 'PATCH', body }),
    onSuccess: () => {
      if (details.current) details.current.open = false;
      router.refresh();
    },
  });

  return (
    <details ref={details} className="min-w-56">
      <summary className="inline-flex min-h-11 cursor-pointer items-center font-semibold text-action underline underline-offset-4">
        {`Taşı: ${name}`}
      </summary>
      <form onSubmit={onSubmit} noValidate className="mt-3 grid gap-3">
        {error && <Notice tone="danger">{error.message}</Notice>}
        <Select
          name="outcome"
          label="Yeni sonuç"
          placeholder="Seç"
          defaultValue=""
          options={OUTCOMES.filter((outcome) => outcome !== current).map((outcome) => ({
            value: outcome,
            label: OUTCOME_LABELS[outcome],
          }))}
          error={fields.outcome}
        />
        <TextArea name="reason" label="Gerekçe" rows={2} error={fields.reason} />
        <div>
          <Button type="submit" pending={pending} pendingLabel="Taşınıyor">
            Taşı
          </Button>
        </div>
      </form>
    </details>
  );
}
