'use client';

import { CATEGORY_LABELS, type Category, updateQuotaSchema } from '@gamejam/shared';
import { NumberField } from '@/components/form-parts';
import { SaveForm } from '@/components/save-form';
import { TextArea } from '@/components/ui';
import { api } from '@/lib/api';
import type { SettingsOverview } from '@/lib/server-api';

export function QuotaForm({
  eventId,
  category,
  quota,
  readOnly,
}: {
  eventId: string;
  category: Category;
  quota: SettingsOverview['quotas'][number] | undefined;
  readOnly: boolean;
}) {
  const capacity = quota?.capacity ?? 0;
  const waitlistCapacity = quota?.waitlistCapacity ?? 0;
  const occupied = quota?.occupied ?? 0;
  return (
    <section
      aria-label={CATEGORY_LABELS[category]}
      className="grid gap-5 border-t border-line py-8 first:border-t-0 first:pt-0"
    >
      <div>
        <h3 className="text-xl font-bold">{CATEGORY_LABELS[category]}</h3>
        <p className="mt-1 text-ink-soft">
          Dolu yer: <strong className="text-ink">{occupied}</strong> (onaylayanlar ve geçerli davetler).
          Kontenjan bunun altına indirilemez.
        </p>
      </div>
      <SaveForm
        schema={updateQuotaSchema}
        readOnly={readOnly}
        resetKey={`${capacity}-${waitlistCapacity}`}
        send={(body) => api(`/events/${eventId}/quotas/${category}`, { method: 'PUT', body })}
      >
        {(errors) => (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
              <NumberField name="capacity" label="Asıl kontenjan" value={capacity} error={errors.capacity} />
              <NumberField
                name="waitlistCapacity"
                label="Yedek kontenjan"
                value={waitlistCapacity}
                error={errors.waitlistCapacity}
              />
            </div>
            <TextArea
              name="reason"
              label="Değişiklik gerekçesi"
              rows={2}
              error={errors.reason}
              hint="Denetim kaydına yazılır (en az 5 karakter)."
            />
          </>
        )}
      </SaveForm>
    </section>
  );
}
