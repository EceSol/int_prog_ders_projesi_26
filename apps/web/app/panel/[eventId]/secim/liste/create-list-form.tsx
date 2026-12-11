'use client';

import { createSelectionListSchema, recuseSchema } from '@gamejam/shared';
import { useRouter } from 'next/navigation';
import { z } from 'zod';
import { Button, Notice, TextArea } from '@/components/ui';
import { api } from '@/lib/api';
import { useApiForm } from '@/lib/use-api-form';

const correctionSchema = z.object({ reason: recuseSchema.shape.reason });

interface Created {
  id: string;
  version: number;
  entryCount: number;
  correction: boolean;
  missing: unknown[];
}

/**
 * Kesinleşmiş liste yoksa puanlardan yeni taslak hesaplanır. Varsa bu bir düzeltme sürümüdür:
 * eski liste saklanır, gerekçe zorunludur.
 */
export function CreateListForm({ eventId, hasFinal }: { eventId: string; hasFinal: boolean }) {
  const router = useRouter();
  const schema: z.ZodType<{ reason?: string | undefined }> = hasFinal
    ? correctionSchema
    : createSelectionListSchema;
  const { onSubmit, pending, error, fields } = useApiForm({
    schema,
    send: (body) => api<Created>(`/events/${eventId}/selection-lists`, { method: 'POST', body }),
    onSuccess: (created) => {
      router.push(`/panel/${eventId}/secim/liste?liste=${created.id}`);
      router.refresh();
    },
  });

  return (
    <form onSubmit={onSubmit} noValidate className="grid max-w-prose gap-4">
      {error && <Notice tone="danger">{error.message}</Notice>}
      {hasFinal ? (
        <TextArea
          name="reason"
          label="Düzeltme gerekçesi"
          hint="Kesinleşmiş liste silinmez; düzeltme yeni bir sürüm olarak açılır ve gerekçesi kayda geçer."
          rows={3}
          error={fields.reason}
        />
      ) : (
        <p className="text-ink-soft">
          Liste, gönderilmiş puanlardan hesaplanır. Taslağı kesinleştirmeden önce elle değiştirebilirsin.
        </p>
      )}
      <div>
        <Button type="submit" pending={pending} pendingLabel="Hazırlanıyor">
          {hasFinal ? 'Düzeltme sürümü aç' : 'Yeni liste hesapla'}
        </Button>
      </div>
    </form>
  );
}
