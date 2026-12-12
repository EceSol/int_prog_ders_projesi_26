'use client';

import {
  CHOICE_FIELD_TYPES,
  createFormVersionSchema,
  FORM_FIELD_TYPE_LABELS,
  FORM_FIELD_TYPES,
  type FormFieldType,
  MAX_FORM_FIELDS,
} from '@gamejam/shared';
import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { Button, Checkbox, EmptyState, Field, Notice, Select, TextArea } from '@/components/ui';
import { api } from '@/lib/api';
import type { FormFieldView } from '@/lib/server-api';

interface Draft {
  uid: string;
  key: string;
  label: string;
  helpText: string;
  type: FormFieldType;
  required: boolean;
  /** Her satır bir seçenek. */
  options: string;
}

const TYPE_OPTIONS = FORM_FIELD_TYPES.map((value) => ({ value, label: FORM_FIELD_TYPE_LABELS[value] }));

/** "Hangi oyun motoru?" → "hangi_oyun_motoru": anahtar, yanıtın saklandığı ad olduğu için güvenli karakterlerden kurulur. */
function keyFrom(label: string): string {
  const folded = label
    .toLocaleLowerCase('tr')
    .replaceAll('ç', 'c')
    .replaceAll('ğ', 'g')
    .replaceAll('ı', 'i')
    .replaceAll('ö', 'o')
    .replaceAll('ş', 's')
    .replaceAll('ü', 'u')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
  return /^[a-z]/.test(folded) ? folded : folded ? `soru_${folded}`.slice(0, 40) : '';
}

const toDraft = (field: FormFieldView, index: number): Draft => ({
  uid: `var-${index}`,
  key: field.key,
  label: field.label,
  helpText: field.helpText,
  type: field.type,
  required: field.required,
  options: field.options.join('\n'),
});

/**
 * Form oluşturucu. Düzenleme yeni sürüm açar; "Kaydet ve etkinleştir" yeni sürümü aynı anda etkin yapar.
 * Hata yolları API'ninkiyle aynıdır ("fields.2.key"), her biri kendi sorusunun altında görünür.
 */
export function FormBuilder({ eventId, initial }: { eventId: string; initial: FormFieldView[] }) {
  const router = useRouter();
  const counter = useRef(0);
  const [rows, setRows] = useState<Draft[]>(() => initial.map(toDraft));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<{ tone: 'danger' | 'success'; text: string }>();
  const [busy, setBusy] = useState<'save' | 'activate'>();

  const update = (uid: string, patch: Partial<Draft>) =>
    setRows((current) => current.map((row) => (row.uid === uid ? { ...row, ...patch } : row)));
  const move = (index: number, by: -1 | 1) =>
    setRows((current) => {
      const next = [...current];
      const [item] = next.splice(index, 1);
      if (item) next.splice(index + by, 0, item);
      return next;
    });
  const add = () =>
    setRows((current) => [
      ...current,
      {
        uid: `yeni-${counter.current++}`,
        key: '',
        label: '',
        helpText: '',
        type: 'short_text',
        required: false,
        options: '',
      },
    ]);

  async function save(activate: boolean) {
    setMessage(undefined);
    const payload = {
      fields: rows.map((row) => ({
        key: row.key,
        label: row.label,
        helpText: row.helpText,
        type: row.type,
        required: row.required,
        options: CHOICE_FIELD_TYPES.includes(row.type)
          ? row.options
              .split('\n')
              .map((option) => option.trim())
              .filter(Boolean)
          : [],
      })),
    };
    const parsed = createFormVersionSchema.safeParse(payload);
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) next[issue.path.join('.')] ??= issue.message;
      setErrors(next);
      setMessage({ tone: 'danger', text: 'Bazı soruları düzeltmen gerekiyor.' });
      return;
    }
    setErrors({});
    setBusy(activate ? 'activate' : 'save');
    const created = await api<{ id: string; version: number }>(`/events/${eventId}/application-form`, {
      method: 'POST',
      body: parsed.data,
    });
    if (!created.ok) {
      setBusy(undefined);
      setErrors(created.error.fields);
      setMessage({ tone: 'danger', text: created.error.message });
      return;
    }
    if (activate) {
      const activated = await api(`/events/${eventId}/application-form/${created.data.id}/activate`, {
        method: 'POST',
      });
      if (!activated.ok) {
        setBusy(undefined);
        setMessage({
          tone: 'danger',
          text: `Sürüm ${created.data.version} kaydedildi ama etkinleştirilemedi: ${activated.error.message}`,
        });
        router.refresh();
        return;
      }
    }
    setBusy(undefined);
    setMessage({
      tone: 'success',
      text: activate
        ? `Sürüm ${created.data.version} kaydedildi ve etkinleştirildi.`
        : `Sürüm ${created.data.version} kaydedildi. Adaylara göstermek için etkinleştir.`,
    });
    router.refresh();
  }

  return (
    <div className="grid gap-6">
      {/* Kayıt sürerken sorular değiştirilemez: gönderilen taslakla ekrandaki bir daha ayrışmasın. */}
      <fieldset
        disabled={busy !== undefined}
        aria-busy={busy !== undefined}
        className="m-0 grid min-w-0 gap-6 border-0 p-0"
      >
        {rows.length === 0 ? (
          <EmptyState title="Henüz soru yok">Aşağıdaki düğmeyle ilk soruyu ekle.</EmptyState>
        ) : (
          <ol className="grid gap-6">
            {rows.map((row, index) => {
              const err = (name: string) => errors[`fields.${index}.${name}`];
              const choice = CHOICE_FIELD_TYPES.includes(row.type);
              return (
                <li key={row.uid} className="grid gap-4 rounded-control border border-line p-4 sm:p-5">
                  <p className="font-bold">Soru {index + 1}</p>
                  <Field
                    name={`label-${row.uid}`}
                    label="Soru"
                    value={row.label}
                    onChange={(event) => update(row.uid, { label: event.target.value })}
                    onBlur={() => {
                      if (!row.key) update(row.uid, { key: keyFrom(row.label) });
                    }}
                    error={err('label')}
                  />
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Select
                      name={`type-${row.uid}`}
                      label="Yanıt türü"
                      options={TYPE_OPTIONS}
                      value={row.type}
                      onChange={(event) => update(row.uid, { type: event.target.value as FormFieldType })}
                      error={err('type')}
                    />
                    <Field
                      name={`key-${row.uid}`}
                      label="Anahtar"
                      value={row.key}
                      onChange={(event) => update(row.uid, { key: event.target.value })}
                      autoCapitalize="none"
                      spellCheck={false}
                      hint="Yanıtın saklandığı ad: küçük harf, rakam ve alt çizgi."
                      error={err('key')}
                    />
                  </div>
                  {choice && (
                    <TextArea
                      name={`options-${row.uid}`}
                      label="Seçenekler"
                      rows={4}
                      value={row.options}
                      onChange={(event) => update(row.uid, { options: event.target.value })}
                      hint="Her satıra bir seçenek yaz (en az iki)."
                      error={err('options')}
                    />
                  )}
                  <Field
                    name={`help-${row.uid}`}
                    label="Açıklama (isteğe bağlı)"
                    value={row.helpText}
                    onChange={(event) => update(row.uid, { helpText: event.target.value })}
                    error={err('helpText')}
                  />
                  <Checkbox
                    name={`required-${row.uid}`}
                    label="Yanıtlamak zorunlu"
                    checked={row.required}
                    onChange={(event) => update(row.uid, { required: event.target.checked })}
                  />
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      variant="quiet"
                      className="px-3"
                      disabled={index === 0}
                      aria-label={`Soru ${index + 1}: yukarı taşı`}
                      onClick={() => move(index, -1)}
                    >
                      Yukarı
                    </Button>
                    <Button
                      type="button"
                      variant="quiet"
                      className="px-3"
                      disabled={index === rows.length - 1}
                      aria-label={`Soru ${index + 1}: aşağı taşı`}
                      onClick={() => move(index, 1)}
                    >
                      Aşağı
                    </Button>
                    <Button
                      type="button"
                      variant="quiet"
                      className="px-3"
                      aria-label={`Soru ${index + 1}: kaldır`}
                      onClick={() => setRows((current) => current.filter((item) => item.uid !== row.uid))}
                    >
                      Kaldır
                    </Button>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
        {errors.fields && rows.length > MAX_FORM_FIELDS && <Notice tone="danger">{errors.fields}</Notice>}

        <div>
          <Button type="button" variant="quiet" onClick={add} disabled={rows.length >= MAX_FORM_FIELDS}>
            Soru ekle
          </Button>
          {rows.length >= MAX_FORM_FIELDS && (
            <p className="mt-2 text-ink-soft">En fazla {MAX_FORM_FIELDS} soru eklenebilir.</p>
          )}
        </div>
      </fieldset>

      {message && <Notice tone={message.tone}>{message.text}</Notice>}
      <div className="flex flex-wrap gap-3">
        <Button
          type="button"
          pending={busy === 'activate'}
          pendingLabel="Kaydediliyor"
          disabled={busy !== undefined}
          onClick={() => save(true)}
        >
          Kaydet ve etkinleştir
        </Button>
        <Button
          type="button"
          variant="quiet"
          pending={busy === 'save'}
          pendingLabel="Kaydediliyor"
          disabled={busy !== undefined}
          onClick={() => save(false)}
        >
          Yalnızca kaydet
        </Button>
      </div>
    </div>
  );
}
