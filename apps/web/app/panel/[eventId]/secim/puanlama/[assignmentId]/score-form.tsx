'use client';

import { NOTE_MAX } from '@gamejam/shared';
import { useRouter } from 'next/navigation';
import { type FormEvent, useMemo, useRef, useState } from 'react';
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

const BAD_NUMBER = 'Geçerli bir sayı gir';

/**
 * Tarayıcı, yarım yazılmış sayıyı ("-" ya da "e" gibi) kutunun değeri olarak boş verir ama kutuyu `badInput`
 * işaretler. Bunu "bilerek boş bıraktı" saymak, kayıtlı puanı sessizce silerdi; bu yüzden alan hatası verilir.
 */
function findBadInputs(form: HTMLFormElement) {
  const found: Record<string, string> = {};
  for (const element of form.elements) {
    if (element instanceof HTMLInputElement && element.validity.badInput) found[element.name] = BAD_NUMBER;
  }
  return found;
}

/** Formdaki bütün değerlerin yazı hali: kaydedilen değerlerle ekrandakinin aynı olup olmadığını anlamak için. */
const valuesOf = (form: HTMLFormElement | null) =>
  form ? JSON.stringify([...new FormData(form)].map(([name, value]) => [name, String(value)])) : '';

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
  const [badFields, setBadFields] = useState<Record<string, string>>({});
  const sentValues = useRef('');
  const draftSchema = useMemo(() => buildSchema(criteria, false), [criteria]);
  const submitSchema = useMemo(() => buildSchema(criteria, true), [criteria]);
  const path = `/events/${eventId}/assignments/${assignmentId}`;

  const draft = useApiForm({
    schema: draftSchema,
    send: (input) => {
      // Kayıt sürerken kutular değişebilir; hangi değerlerin gittiği burada tutulur.
      sentValues.current = valuesOf(form.current);
      return api(`${path}/scores`, { method: 'PUT', body: toBody(criteria, input) });
    },
    // "Kaydedildi" yalnızca gönderilen değerler hâlâ ekrandaysa söylenir; araya yazılan değişiklik kaydedilmedi.
    onSuccess: () => setSaved(valuesOf(form.current) === sentValues.current),
  });

  /** Sunucu hatası ölçütün kutusunun altında görünür (anahtar: scores.<ölçüt kimliği>). */
  const errorOf = (criterion: Criterion) =>
    badFields[fieldName(criterion)] ??
    draft.fields[fieldName(criterion)] ??
    draft.fields[`scores.${criterion.id}`];

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    const formElement = event.currentTarget;
    const bad = findBadInputs(formElement);
    setBadFields(bad);
    setSaved(false);
    const first = Object.keys(bad)[0];
    if (first) {
      event.preventDefault();
      const target = formElement.elements.namedItem(first);
      if (target instanceof HTMLElement) target.focus();
      return;
    }
    void draft.onSubmit(event);
  }

  async function submit() {
    const formElement = form.current;
    const bad = formElement ? findBadInputs(formElement) : {};
    if (Object.keys(bad).length > 0) {
      setBadFields(bad);
      const problems = criteria
        .filter((criterion) => bad[fieldName(criterion)])
        .map((criterion) => `${criterion.name}: ${BAD_NUMBER}`);
      return {
        ok: false,
        error: { code: 'VALIDATION_FAILED', message: problems.join(' · '), fields: {} },
      } as const;
    }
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
      onSubmit={onSubmit}
      onChange={() => {
        setSaved(false);
        setBadFields({});
      }}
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
