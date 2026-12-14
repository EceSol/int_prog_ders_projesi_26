'use client';

import { manualAssignSchema } from '@gamejam/shared';
import { useRouter } from 'next/navigation';
import { useId } from 'react';
import { Button } from '@/components/ui';
import { api } from '@/lib/api';
import { useApiForm } from '@/lib/use-api-form';

export function ManualAssign({
  eventId,
  applicationId,
  applicationNumber,
  evaluators,
}: {
  eventId: string;
  applicationId: string;
  applicationNumber: number;
  evaluators: readonly { id: string; name: string }[];
}) {
  const router = useRouter();
  const id = useId();
  const { onSubmit, pending, error, fields } = useApiForm({
    schema: manualAssignSchema,
    extra: { applicationId },
    send: (body) => api(`/events/${eventId}/assignments`, { method: 'POST', body }),
    onSuccess: () => router.refresh(),
  });
  const message = fields.evaluatorId ?? error?.message;

  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-1.5">
      <div className="flex gap-2">
        <label htmlFor={id} className="sr-only">
          {`Başvuru ${applicationNumber} için değerlendirici`}
        </label>
        <select
          id={id}
          name="evaluatorId"
          defaultValue=""
          aria-invalid={message ? true : undefined}
          aria-describedby={message ? `${id}-hata` : undefined}
          className="min-h-11 min-w-0 flex-1 rounded-control border border-field bg-surface px-2 text-ink hover:border-action aria-invalid:border-danger"
        >
          <option value="">Değerlendirici seç</option>
          {evaluators.map((evaluator) => (
            <option key={evaluator.id} value={evaluator.id}>
              {evaluator.name}
            </option>
          ))}
        </select>
        <Button type="submit" variant="quiet" pending={pending} pendingLabel="Atanıyor">
          Ata
        </Button>
      </div>
      {message && (
        <p id={`${id}-hata`} role="alert" className="text-[0.9375rem] font-medium text-danger">
          {message}
        </p>
      )}
    </form>
  );
}
