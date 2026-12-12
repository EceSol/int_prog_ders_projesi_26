'use client';

import { EVENT_STAGE_LABELS, EVENT_STAGES, updateStagesSchema } from '@gamejam/shared';
import { z } from 'zod';
import { DateTimeField } from '@/components/form-parts';
import { SaveForm } from '@/components/save-form';
import { api } from '@/lib/api';
import { nestDotted } from '@/lib/dotted';
import type { SettingsOverview } from '@/lib/server-api';

// Kutuların adı "application.startsAt" gibi noktalıdır; şema iç içe nesne bekler.
const schema = z.preprocess(nestDotted, updateStagesSchema);

const HINTS = {
  application: 'Başvuru formu bu aralıkta açık kalır.',
  training: 'Eğitim kampının ilk ve son günü.',
  jam: 'Game Jam’in başladığı ve bittiği an.',
  results: 'Sonuçların açıklandığı aralık.',
} as const;

export function StagesForm({
  eventId,
  stages,
  applicationLocked,
  readOnly,
}: {
  eventId: string;
  stages: SettingsOverview['stages'];
  /** Seçim listesi kesinleştiyse başvuru tarihleri değişmez; kutular görünür ama yazılamaz. */
  applicationLocked: boolean;
  readOnly: boolean;
}) {
  return (
    <SaveForm
      schema={schema}
      readOnly={readOnly}
      resetKey={JSON.stringify(stages)}
      send={(body) => api(`/events/${eventId}/stages`, { method: 'PUT', body })}
    >
      {(errors) => (
        <>
          {EVENT_STAGES.map((stage) => {
            const window = stages.find((item) => item.stage === stage);
            const locked = stage === 'application' && applicationLocked;
            return (
              <fieldset
                key={stage}
                className="grid min-w-0 gap-4 border-t border-line pt-5 first:border-t-0 first:pt-0"
              >
                <legend className="mb-1 text-lg font-bold">{EVENT_STAGE_LABELS[stage]}</legend>
                <p className="-mt-3 text-ink-soft">
                  {locked ? 'Seçim listesi kesinleştiği için başvuru tarihleri değişmez.' : HINTS[stage]}
                </p>
                <div className="grid gap-4 sm:grid-cols-2">
                  <DateTimeField
                    name={`${stage}.startsAt`}
                    label="Başlangıç"
                    value={window?.startsAt}
                    error={errors[`${stage}.startsAt`]}
                    readOnly={locked}
                  />
                  <DateTimeField
                    name={`${stage}.endsAt`}
                    label="Bitiş"
                    value={window?.endsAt}
                    error={errors[`${stage}.endsAt`]}
                    readOnly={locked}
                  />
                </div>
              </fieldset>
            );
          })}
        </>
      )}
    </SaveForm>
  );
}
