'use client';

import { creativeEntryKey, creativeValueProblem, normalizeCreativeValue } from '@gamejam/shared';
import { useRouter } from 'next/navigation';
import { type FormEvent, useState } from 'react';
import { flushSync } from 'react-dom';
import { ColorField } from '@/components/color-field';
import { Button, Field, Notice, TextArea } from '@/components/ui';
import { api } from '@/lib/api';
import type { MyCreativeInputs } from '@/lib/server-api';

type Values = Record<string, string>;

const initialValues = (types: MyCreativeInputs['types']): Values =>
  Object.fromEntries(
    types.flatMap((type) =>
      Array.from({ length: type.count }, (_, index) => [
        creativeEntryKey(type.id, index + 1),
        type.values.find((value) => value.slot === index + 1)?.value ?? '',
      ]),
    ),
  );

export function MyInputsForm({
  eventId,
  types,
  locked,
}: {
  eventId: string;
  types: MyCreativeInputs['types'];
  /** Son tarih geçti ya da etkinlik arşivde: kutular kilitli. */
  locked: boolean;
}) {
  const router = useRouter();
  const [values, setValues] = useState<Values>(() => initialValues(types));
  const [errors, setErrors] = useState<Values>({});
  const [general, setGeneral] = useState<string>();
  const [pending, setPending] = useState(false);
  const [saved, setSaved] = useState(false);

  const set = (key: string, value: string) => {
    setValues((current) => ({ ...current, [key]: value }));
    setSaved(false);
  };

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || locked) return;
    const form = event.currentTarget;
    const fail = (fieldErrors: Values, message?: string) => {
      // Hata yazısı önce sayfaya girer, sonra odak taşınır: ekran okuyucu kutuyla birlikte hatayı da okur.
      flushSync(() => {
        setErrors(fieldErrors);
        setGeneral(message);
        setPending(false);
      });
      form.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
    };

    const entries = types.flatMap((type) =>
      Array.from({ length: type.count }, (_, index) => ({
        typeId: type.id,
        slot: index + 1,
        value: normalizeCreativeValue(type.kind, values[creativeEntryKey(type.id, index + 1)] ?? ''),
      })),
    );
    const problems: Values = {};
    for (const type of types) {
      for (let slot = 1; slot <= type.count; slot++) {
        const key = creativeEntryKey(type.id, slot);
        const problem = creativeValueProblem(type.kind, values[key] ?? '', type.maxLength);
        if (problem) problems[key] = problem;
      }
    }
    if (Object.keys(problems).length > 0) {
      fail(problems);
      return;
    }

    setPending(true);
    setSaved(false);
    setGeneral(undefined);
    setErrors({});
    const result = await api(`/events/${eventId}/my/creative-inputs`, { method: 'PUT', body: { entries } });
    if (!result.ok) {
      const known = new Set(
        types.flatMap((type) =>
          Array.from({ length: type.count }, (_, i) => creativeEntryKey(type.id, i + 1)),
        ),
      );
      const placed = Object.fromEntries(
        Object.entries(result.error.fields).filter(([key]) => known.has(key)),
      );
      fail(placed, Object.keys(placed).length > 0 ? undefined : result.error.message);
      return;
    }
    // Kutulara kaydedilen (kırpılmış, rengi büyük harfli) değerler yazılır; sayfa yenilense de yazılanlar yerinde kalır.
    setValues(
      Object.fromEntries(entries.map((entry) => [creativeEntryKey(entry.typeId, entry.slot), entry.value])),
    );
    setPending(false);
    setSaved(true);
    router.refresh();
  }

  return (
    <form onSubmit={onSubmit} method="post" noValidate className="grid max-w-2xl gap-8">
      <fieldset disabled={locked} className="grid min-w-0 gap-8">
        {types.map((type) => (
          <fieldset
            key={type.id}
            className="grid min-w-0 gap-4 border-t border-line pt-6 first:border-t-0 first:pt-0"
          >
            <legend className="text-xl font-bold">{type.label}</legend>
            <p className="-mt-1 text-ink-soft">
              {type.kind === 'color'
                ? `${type.count} renk seç. Boş bıraktığın kutu girilmemiş sayılır.`
                : `${type.count} tane yaz, her biri en fazla ${type.maxLength} karakter.`}
            </p>
            {Array.from({ length: type.count }, (_, index) => {
              const slot = index + 1;
              const key = creativeEntryKey(type.id, slot);
              const label = type.count > 1 ? `${type.label} ${slot}` : type.label;
              if (type.kind === 'color') {
                return (
                  <ColorField
                    key={key}
                    name={key}
                    label={label}
                    value={values[key] ?? ''}
                    onChange={(value) => set(key, value)}
                    hint="#RRGGBB biçiminde, örneğin #1A2B3C."
                    error={errors[key]}
                  />
                );
              }
              const Control = type.kind === 'sentence' ? TextArea : Field;
              return (
                <Control
                  key={key}
                  name={key}
                  label={label}
                  value={values[key] ?? ''}
                  onChange={(event) => set(key, event.target.value)}
                  error={errors[key]}
                  {...(type.kind === 'sentence' ? { rows: 3 } : { autoComplete: 'off' })}
                />
              );
            })}
          </fieldset>
        ))}
      </fieldset>
      {general && <Notice tone="danger">{general}</Notice>}
      {!locked && (
        <div className="flex flex-wrap items-center gap-4">
          <Button type="submit" pending={pending} pendingLabel="Kaydediliyor">
            Kaydet
          </Button>
          {saved && <Notice tone="success">Girdilerin kaydedildi.</Notice>}
        </div>
      )}
    </form>
  );
}
