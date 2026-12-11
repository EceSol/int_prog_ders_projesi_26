'use client';

import { NOTE_MAX } from '@gamejam/shared';
import { useRouter } from 'next/navigation';
import { useMemo, useRef, useState } from 'react';
import { z } from 'zod';
import { ConfirmButton } from '@/components/confirm-button';
import { Button, Field, Notice, TextArea } from '@/components/ui';
import { api } from '@/lib/api';
import type { AssignmentDetail } from '@/lib/selection';
import { useApiForm } from '@/lib/use-api-form';

type Criterion = AssignmentDetail['criteria'][number];

const fieldName = (criterion: Criterion) => `score_${criterion.id}`;

/** Bir ölçütün puan kutusu. Taslakta boş bırakılabilir; göndermede zorunludur. Aralık ölçütün kendisinden gelir. */
function scoreField(criterion: Criterion, required: boolean) {
  return z.string().transform((raw, context): number | undefined => {
    const text = raw.trim();
    if (text === '') {
      if (required) context.addIssue({ code: 'custom', message: 'Puan gir' });
      return undefined;
    }
    const value = Number(text);
    if (!Number.isInteger(value)) {
      context.addIssue({ code: 'custom', message: 'Tam sayı gir' });
      return z.NEVER;
    }
    if (value < criterion.minScore || value > criterion.maxScore) {
      context.addIssue({
        code: 'custom',
        message: `Puan ${criterion.minScore} ile ${criterion.maxScore} arasında olmalı`,
      });
      return z.NEVER;
    }
    return value;
  });
}

function buildSchema(criteria: readonly Criterion[], required: boolean) {
  const scores = Object.fromEntries(
    criteria.map((criterion) => [fieldName(criterion), scoreField(criterion, required)]),
  );
  return z.object({
    ...scores,
    privateNote: z.string().trim().max(NOTE_MAX, `Not en fazla ${NOTE_MAX} karakter olabilir`),
  });
}

/** Ekran değerleri API gövdesine çevrilir: yalnızca doldurulmuş puanlar gider. */
function toBody(criteria: readonly Criterion[], values: Record<string, unknown>) {
  const scores: Record<string, number> = {};
  for (const criterion of criteria) {
    const value = values[fieldName(criterion)];
    if (typeof value === 'number') scores[criterion.id] = value;
  }
  return { scores, privateNote: String(values.privateNote ?? '') };
}

export function ScoreForm({
  eventId,
  assignmentId,
  criteria,
  initialScores,
  initialNote,
}: {
  eventId: string;
  assignmentId: string;
  criteria: readonly Criterion[];
  initialScores: Record<string, number>;
  initialNote: string;
}) {
  const router = useRouter();
  const form = useRef<HTMLFormElement>(null);
  const [saved, setSaved] = useState(false);
  const draftSchema = useMemo(() => buildSchema(criteria, false), [criteria]);
  const submitSchema = useMemo(() => buildSchema(criteria, true), [criteria]);
  const path = `/events/${eventId}/assignments/${assignmentId}`;

  const draft = useApiForm({
    schema: draftSchema,
    send: (input) => api(`${path}/scores`, { method: 'PUT', body: toBody(criteria, input) }),
    onSuccess: () => setSaved(true),
  });

  /** Sunucu hatası ölçütün kutusunun altında görünür (anahtar: scores.<ölçüt kimliği>). */
  const errorOf = (criterion: Criterion) =>
    draft.fields[fieldName(criterion)] ?? draft.fields[`scores.${criterion.id}`];

  async function submit() {
    const formElement = form.current;
    const parsed = submitSchema.safeParse(Object.fromEntries(formElement ? new FormData(formElement) : []));
    if (!parsed.success) {
      const problems = parsed.error.issues.map((issue) => {
        const criterion = criteria.find((item) => fieldName(item) === issue.path[0]);
        return criterion ? `${criterion.name}: ${issue.message}` : issue.message;
      });
      return {
        ok: false,
        error: { code: 'VALIDATION_FAILED', message: problems.join(' · '), fields: {} },
      } as const;
    }
    return api(`${path}/submit`, { method: 'POST', body: toBody(criteria, parsed.data) });
  }

  return (
    <form
      ref={form}
      onSubmit={draft.onSubmit}
      onChange={() => setSaved(false)}
      noValidate
      className="grid gap-6"
    >
      {draft.error && <Notice tone="danger">{draft.error.message}</Notice>}
      <div className="grid gap-5">
        {criteria.map((criterion) => (
          <Field
            key={criterion.id}
            name={fieldName(criterion)}
            label={`${criterion.name} (${criterion.minScore}–${criterion.maxScore}, ağırlık %${criterion.weight})`}
            hint={criterion.description || undefined}
            type="number"
            inputMode="numeric"
            min={criterion.minScore}
            max={criterion.maxScore}
            step={1}
            defaultValue={initialScores[criterion.id] ?? ''}
            error={errorOf(criterion)}
            className="max-w-40"
          />
        ))}
      </div>
      <TextArea
        name="privateNote"
        label="Özel not"
        hint="Puanını gönderene kadar bu notu yalnızca sen görürsün."
        rows={4}
        defaultValue={initialNote}
        error={draft.fields.privateNote}
      />
      {saved && (
        <Notice tone="success">
          Taslak kaydedildi. Puanı göndermeden önce istediğin kadar değiştirebilirsin.
        </Notice>
      )}
      <div className="flex flex-wrap gap-3">
        <Button type="submit" variant="quiet" pending={draft.pending} pendingLabel="Kaydediliyor">
          Taslağı kaydet
        </Button>
        <ConfirmButton
          label="Puanı gönder"
          title="Puanı gönder"
          confirmLabel="Gönder"
          pendingLabel="Gönderiliyor"
          onConfirm={submit}
          onDone={() => router.refresh()}
        >
          <p>
            Gönderdikten sonra puanlarını ve notunu değiştiremezsin. Her ölçüt için bir puan girmiş olmalısın;
            eksik ya da aralık dışı puan gönderilmez.
          </p>
        </ConfirmButton>
      </div>
    </form>
  );
}
