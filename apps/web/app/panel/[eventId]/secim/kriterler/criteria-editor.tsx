'use client';

import { CRITERIA_MAX, replaceCriteriaSchema } from '@gamejam/shared';
import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { ConfirmButton } from '@/components/confirm-button';
import { Button, Field, Notice, TextArea } from '@/components/ui';
import { api } from '@/lib/api';
import type { CriterionView } from '@/lib/selection';

interface Row {
  key: number;
  name: string;
  description: string;
  minScore: string;
  maxScore: string;
  weight: string;
}

type Errors = Record<string, string>;

/** Kaydedilmiş hal ile ekrandaki halin karşılaştırılması için: satır anahtarı dışındaki her şey. */
const snapshotOf = (rows: readonly Row[]) =>
  JSON.stringify(rows.map((row) => [row.name, row.description, row.minScore, row.maxScore, row.weight]));

const toNumber = (value: string) => (value.trim() === '' ? Number.NaN : Number(value));

const toRow = (criterion: CriterionView, key: number): Row => ({
  key,
  name: criterion.name,
  description: criterion.description,
  minScore: String(criterion.minScore),
  maxScore: String(criterion.maxScore),
  weight: String(criterion.weight),
});

/** Ekrandaki satırlar API'nin beklediği biçime çevrilir; doğrulamayı ortak şema yapar. */
function validate(rows: readonly Row[]) {
  const parsed = replaceCriteriaSchema.safeParse({
    criteria: rows.map((row) => ({
      name: row.name,
      description: row.description,
      minScore: toNumber(row.minScore),
      maxScore: toNumber(row.maxScore),
      weight: toNumber(row.weight),
    })),
  });
  if (parsed.success) return { data: parsed.data, errors: {} as Errors };
  const errors: Errors = {};
  for (const issue of parsed.error.issues) {
    const [, index, field] = issue.path;
    const key = typeof index === 'number' && typeof field === 'string' ? `${index}.${field}` : 'form';
    // Boş ya da sayı olmayan kutu şemada İngilizce "invalid_type" olur; kişiye düz Türkçe söylenir.
    errors[key] ??= issue.code === 'invalid_type' && field !== 'name' ? 'Bir sayı gir' : issue.message;
  }
  return { data: undefined, errors };
}

export function CriteriaEditor({
  eventId,
  setId,
  version,
  initial,
  initialRevision,
}: {
  eventId: string;
  setId: string;
  version: number;
  initial: readonly CriterionView[];
  /** Sayfa açılırken sunucudaki taslağın özeti. */
  initialRevision: string;
}) {
  const router = useRouter();
  const nextKey = useRef(initial.length);
  const [rows, setRows] = useState<Row[]>(() =>
    initial.length > 0
      ? initial.map(toRow)
      : [{ key: 0, name: '', description: '', minScore: '0', maxScore: '10', weight: '' }],
  );
  const [errors, setErrors] = useState<Errors>({});
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<{ tone: 'success' | 'danger'; text: string }>();
  const [savedSnapshot, setSavedSnapshot] = useState(() => snapshotOf(rows));
  // Etkinleştirirken "ekranda gördüğüm sürüm" gönderilir: açılışta sunucudan gelen, kaydedince kaydın döndürdüğü.
  // Başkası araya girip taslağı değiştirirse API etkinleştirmeyi reddeder; eski bakışla yayına alınmaz.
  const [revision, setRevision] = useState(initialRevision);

  const snapshot = snapshotOf(rows);
  const dirty = snapshot !== savedSnapshot;
  const total = rows.reduce(
    (sum, row) => sum + (Number.isFinite(toNumber(row.weight)) ? toNumber(row.weight) : 0),
    0,
  );
  const totalNote =
    total === 100
      ? 'Toplam tam 100.'
      : total < 100
        ? `Toplam ${100 - total} eksik: 100 olmalı.`
        : `Toplam ${total - 100} fazla: 100 olmalı.`;

  function update(key: number, patch: Partial<Row>) {
    setRows((current) => current.map((row) => (row.key === key ? { ...row, ...patch } : row)));
    setMessage(undefined);
  }

  async function save() {
    const { data, errors: found } = validate(rows);
    setErrors(found);
    setMessage(undefined);
    if (!data) {
      setMessage({ tone: 'danger', text: 'Formda düzeltilmesi gereken yerler var.' });
      return;
    }
    setPending(true);
    const result = await api<{ revision: string }>(`/events/${eventId}/criteria-sets/${setId}/criteria`, {
      method: 'PUT',
      body: data,
    });
    setPending(false);
    if (!result.ok) {
      const mapped: Errors = {};
      for (const [path, text] of Object.entries(result.error.fields)) {
        const match = /^criteria\.(\d+)\.(\w+)$/.exec(path);
        mapped[match ? `${match[1]}.${match[2]}` : 'form'] ??= text;
      }
      setErrors(mapped);
      setMessage({ tone: 'danger', text: result.error.message });
      return;
    }
    setSavedSnapshot(snapshot);
    setRevision(result.data.revision);
    setMessage({ tone: 'success', text: 'Taslak kaydedildi.' });
    router.refresh();
  }

  const activatable = !dirty && total === 100 && rows.length > 0;

  return (
    <div className="grid gap-6">
      <div className="grid gap-4">
        {rows.map((row, index) => (
          <fieldset key={row.key} className="grid gap-4 rounded-control border border-line bg-surface p-4">
            <legend className="px-1 font-semibold">{`Ölçüt ${index + 1}`}</legend>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                name={`name-${row.key}`}
                label="Ad"
                value={row.name}
                maxLength={80}
                error={errors[`${index}.name`]}
                onChange={(event) => update(row.key, { name: event.target.value })}
              />
              <TextArea
                name={`description-${row.key}`}
                label="Açıklama (isteğe bağlı)"
                hint="Puanlayan kişi neye bakacağını buradan okur."
                rows={2}
                value={row.description}
                error={errors[`${index}.description`]}
                onChange={(event) => update(row.key, { description: event.target.value })}
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-3">
              <Field
                name={`min-${row.key}`}
                label="En düşük puan"
                type="number"
                inputMode="numeric"
                value={row.minScore}
                error={errors[`${index}.minScore`]}
                onChange={(event) => update(row.key, { minScore: event.target.value })}
              />
              <Field
                name={`max-${row.key}`}
                label="En yüksek puan"
                type="number"
                inputMode="numeric"
                value={row.maxScore}
                error={errors[`${index}.maxScore`]}
                onChange={(event) => update(row.key, { maxScore: event.target.value })}
              />
              <Field
                name={`weight-${row.key}`}
                label="Ağırlık (%)"
                type="number"
                inputMode="numeric"
                value={row.weight}
                error={errors[`${index}.weight`]}
                onChange={(event) => update(row.key, { weight: event.target.value })}
              />
            </div>
            <div>
              <Button
                type="button"
                variant="quiet"
                disabled={rows.length === 1}
                onClick={() => {
                  setRows((current) => current.filter((item) => item.key !== row.key));
                  setMessage(undefined);
                }}
              >
                {`Ölçüt ${index + 1} sil`}
              </Button>
            </div>
          </fieldset>
        ))}
      </div>

      <div className="grid gap-2">
        <p className="font-semibold">
          Ağırlık toplamı: {total} / 100
          <span className="font-normal text-ink-soft"> — {totalNote}</span>
        </p>
        <progress
          value={Math.min(total, 100)}
          max={100}
          aria-label="Ağırlık toplamı"
          className="h-2.5 w-full max-w-md"
        />
      </div>

      {errors.form && <Notice tone="danger">{errors.form}</Notice>}
      {message && <Notice tone={message.tone}>{message.text}</Notice>}

      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          variant="quiet"
          disabled={rows.length >= CRITERIA_MAX}
          onClick={() => {
            nextKey.current += 1;
            setRows((current) => [
              ...current,
              { key: nextKey.current, name: '', description: '', minScore: '0', maxScore: '10', weight: '' },
            ]);
          }}
        >
          Ölçüt ekle
        </Button>
        <Button type="button" pending={pending} pendingLabel="Kaydediliyor" onClick={save}>
          Taslağı kaydet
        </Button>
        <ConfirmButton
          label={`Sürüm ${version}’i etkinleştir`}
          title={`Sürüm ${version} etkinleştirilsin mi?`}
          confirmLabel="Etkinleştir"
          pendingLabel="Etkinleştiriliyor"
          disabled={!activatable}
          onConfirm={() =>
            api(`/events/${eventId}/criteria-sets/${setId}/activate`, { method: 'POST', body: { revision } })
          }
          onDone={() => router.refresh()}
        >
          <p>
            Bu sürüm geçerli olur, önceki etkin sürüm kullanımdan kalkar. Daha önce puanlama yapıldıysa
            başvurular, aynı değerlendiricilere yeni sürümle yeniden puanlanmak üzere açılır; eski ve yeni
            sürümün puanları birbirine karıştırılmaz.
          </p>
        </ConfirmButton>
      </div>
      {!activatable && (
        <p className="text-ink-soft">
          {dirty
            ? 'Etkinleştirmeden önce taslağı kaydet.'
            : 'Etkinleştirmek için ağırlıkların toplamı tam 100 olmalı.'}
        </p>
      )}
    </div>
  );
}
