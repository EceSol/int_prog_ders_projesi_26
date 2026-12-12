'use client';

import {
  CREATIVE_INPUT_KIND_LABELS,
  type CreativeInputKind,
  creativeInputTypeSchema,
  updateCreativeInputTypeSchema,
} from '@gamejam/shared';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { RowActions } from '@/components/row-actions';
import { SaveForm } from '@/components/save-form';
import { Button, EmptyState, Field, Notice, Select } from '@/components/ui';
import { api } from '@/lib/api';
import type { CreativeInputTypeItem } from '@/lib/server-api';
import { useReorder } from '@/lib/use-reorder';

type TypeRow = CreativeInputTypeItem & { entered: number };

const KIND_OPTIONS = (Object.keys(CREATIVE_INPUT_KIND_LABELS) as CreativeInputKind[]).map((kind) => ({
  value: kind,
  label: CREATIVE_INPUT_KIND_LABELS[kind],
}));

/** Rengin uzunluğu sabittir (#RRGGBB); öteki türlerde karakter sınırı sorulur. */
function LengthField({ error, value }: { error?: string; value?: number }) {
  return (
    <Field
      name="maxLength"
      label="En fazla kaç karakter?"
      hint="1 ile 500 arası."
      inputMode="numeric"
      autoComplete="off"
      defaultValue={value === undefined ? '' : String(value)}
      error={error}
      className="sm:max-w-40"
    />
  );
}

function TypeRowView({
  eventId,
  item,
  index,
  count,
  busy,
  onMove,
  readOnly,
}: {
  eventId: string;
  item: TypeRow;
  index: number;
  count: number;
  busy: boolean;
  onMove: (by: -1 | 1) => void;
  readOnly: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const path = `/events/${eventId}/creative-inputs/types/${item.id}`;

  if (editing) {
    return (
      <li className="py-5">
        <SaveForm
          schema={updateCreativeInputTypeSchema}
          send={(body) => api(path, { method: 'PATCH', body })}
          onSaved={() => setEditing(false)}
          actions={
            <Button type="button" variant="quiet" onClick={() => setEditing(false)}>
              Vazgeç
            </Button>
          }
        >
          {(errors) => (
            <>
              <p className="text-ink-soft">
                Tür: {CREATIVE_INPUT_KIND_LABELS[item.kind]}. Tür sonradan değişmez; yanlışsa silip yenisini
                ekle.
              </p>
              <Field name="label" label="Ad" defaultValue={item.label} error={errors.label} />
              <Field
                name="count"
                label="Kişi başına kaç tane?"
                hint={
                  item.entered > 0 ? 'Girdi girilmiş: sayı artırılabilir, azaltılamaz.' : '1 ile 10 arası.'
                }
                inputMode="numeric"
                autoComplete="off"
                defaultValue={String(item.count)}
                error={errors.count}
                className="sm:max-w-40"
              />
              {item.kind !== 'color' && <LengthField value={item.maxLength} error={errors.maxLength} />}
            </>
          )}
        </SaveForm>
      </li>
    );
  }

  return (
    <li className="flex flex-wrap items-start gap-x-6 gap-y-3 py-4">
      <div className="min-w-0 flex-1">
        <p className="font-semibold wrap-anywhere">{item.label}</p>
        <p className="mt-1 text-ink-soft">
          {CREATIVE_INPUT_KIND_LABELS[item.kind]} · kişi başına {item.count} tane
          {item.kind === 'color' ? ' · #RRGGBB' : ` · en fazla ${item.maxLength} karakter`} ·{' '}
          {item.entered > 0 ? `${item.entered} girdi girilmiş` : 'henüz girdi yok'}
        </p>
      </div>
      <RowActions
        subject={item.label}
        index={index}
        count={count}
        busy={busy}
        onMove={onMove}
        onEdit={() => setEditing(true)}
        deletePath={path}
        deleteText={
          item.entered > 0
            ? 'Bu türde girdi girilmiş; silinemez.'
            : 'Bu tür katılımcılara sorulmaz olur. Bu işlem geri alınamaz.'
        }
        readOnly={readOnly}
      />
    </li>
  );
}

export function InputTypeManager({
  eventId,
  items,
  readOnly,
}: {
  eventId: string;
  items: TypeRow[];
  readOnly: boolean;
}) {
  const router = useRouter();
  const [defaults, setDefaults] = useState<{ pending: boolean; error?: string }>({ pending: false });
  const reorder = useReorder(
    `/events/${eventId}/creative-inputs/types/order`,
    items.map((item) => item.id),
  );

  async function addDefaults() {
    setDefaults({ pending: true });
    const result = await api(`/events/${eventId}/creative-inputs/types/defaults`, { method: 'POST' });
    if (result.ok) {
      setDefaults({ pending: false });
      router.refresh();
    } else setDefaults({ pending: false, error: result.error.message });
  }

  return (
    <div className="grid max-w-2xl gap-10">
      <section aria-labelledby="turler-liste">
        <h3 id="turler-liste" className="text-xl font-bold">
          Sorulan girdiler
        </h3>
        {reorder.error && (
          <div className="mt-3">
            <Notice tone="danger">{reorder.error}</Notice>
          </div>
        )}
        {items.length === 0 ? (
          <div className="mt-3 grid justify-items-start gap-4">
            <EmptyState title="Henüz girdi türü yok">
              {readOnly
                ? 'Bu etkinlikte katılımcılara girdi sorulmuyor.'
                : 'Varsayılanı ekleyebilir (2 kavram, 2 renk, 1 cümle) ya da aşağıdan kendi türünü tanımlayabilirsin.'}
            </EmptyState>
            {!readOnly && (
              <Button type="button" onClick={addDefaults} pending={defaults.pending} pendingLabel="Ekleniyor">
                Varsayılan türleri ekle
              </Button>
            )}
            {defaults.error && <Notice tone="danger">{defaults.error}</Notice>}
          </div>
        ) : (
          <ol className="mt-3 divide-y divide-line border-y border-line">
            {items.map((item, index) => (
              <TypeRowView
                key={item.id}
                eventId={eventId}
                item={item}
                index={index}
                count={items.length}
                busy={reorder.pending}
                onMove={(by) => reorder.move(index, by)}
                readOnly={readOnly}
              />
            ))}
          </ol>
        )}
      </section>

      {!readOnly && (
        <section aria-labelledby="tur-yeni" className="grid gap-4">
          <h3 id="tur-yeni" className="text-xl font-bold">
            Yeni girdi türü
          </h3>
          <SaveForm
            schema={creativeInputTypeSchema}
            resetKey={String(items.length)}
            submitLabel="Ekle"
            pendingLabel="Ekleniyor"
            savedMessage="Tür eklendi."
            send={(body) => api(`/events/${eventId}/creative-inputs/types`, { method: 'POST', body })}
          >
            {(errors) => (
              <>
                <Select
                  name="kind"
                  label="Tür"
                  options={KIND_OPTIONS}
                  placeholder="Seç"
                  defaultValue=""
                  error={errors.kind}
                />
                <Field name="label" label="Ad" hint="Katılımcıların göreceği başlık." error={errors.label} />
                <Field
                  name="count"
                  label="Kişi başına kaç tane?"
                  hint="1 ile 10 arası."
                  inputMode="numeric"
                  autoComplete="off"
                  defaultValue="1"
                  error={errors.count}
                  className="sm:max-w-40"
                />
                <Field
                  name="maxLength"
                  label="En fazla kaç karakter?"
                  hint="Boş bırakırsan türe göre varsayılan kullanılır. Renkte uzunluk sabittir (#RRGGBB)."
                  inputMode="numeric"
                  autoComplete="off"
                  error={errors.maxLength}
                  className="sm:max-w-40"
                />
              </>
            )}
          </SaveForm>
        </section>
      )}
    </div>
  );
}
