'use client';

import { SPONSOR_SUPPORT_KINDS, sponsorSchema, updateSponsorSchema } from '@gamejam/shared';
import { useState } from 'react';
import { RowActions } from '@/components/row-actions';
import { SaveForm } from '@/components/save-form';
import { Button, EmptyState, Field, Notice, Select, TextArea } from '@/components/ui';
import { api } from '@/lib/api';
import { formatKurus, kurusToInput } from '@/lib/money';
import type { SponsorItem } from '@/lib/server-api';
import { useReorder } from '@/lib/use-reorder';

const KIND_LABELS: Record<(typeof SPONSOR_SUPPORT_KINDS)[number], string> = {
  cash: 'Nakdi destek',
  in_kind: 'Ayni destek (ürün, hizmet, mekân)',
};
const KIND_OPTIONS = SPONSOR_SUPPORT_KINDS.map((value) => ({ value, label: KIND_LABELS[value] }));

function SponsorFields({ errors, item }: { errors: Record<string, string>; item?: SponsorItem }) {
  return (
    <>
      <Field name="name" label="Sponsor adı" defaultValue={item?.name} error={errors.name} />
      <Field
        name="tier"
        label="Düzey"
        defaultValue={item?.tier}
        error={errors.tier}
        hint="Örn. Altın, Ana sponsor. Boş bırakabilirsin."
        className="sm:max-w-72"
      />
      <Field
        name="websiteUrl"
        label="İnternet sitesi"
        type="url"
        inputMode="url"
        autoComplete="off"
        defaultValue={item?.websiteUrl ?? ''}
        error={errors.websiteUrl}
        hint="https:// ile başlamalı. Boş bırakabilirsin."
      />
      <Select
        name="supportKind"
        label="Destek türü"
        options={KIND_OPTIONS}
        defaultValue={item?.supportKind ?? 'in_kind'}
        error={errors.supportKind}
        className="sm:max-w-96"
      />
      <Field
        name="amountKurus"
        label="Tutar (TL)"
        inputMode="decimal"
        autoComplete="off"
        defaultValue={kurusToInput(item?.amountKurus)}
        error={errors.amountKurus}
        hint="Örn. 1500 ya da 1500,50. Yalnızca organizatörler görür, etkinlik sayfasında görünmez."
        className="sm:max-w-48"
      />
      <TextArea
        name="supportNote"
        label="Destek notu"
        rows={3}
        defaultValue={item?.supportNote}
        error={errors.supportNote}
        hint="Yalnızca organizatörler görür."
      />
    </>
  );
}

function SponsorRow({
  eventId,
  item,
  index,
  count,
  busy,
  onMove,
  readOnly,
}: {
  eventId: string;
  item: SponsorItem;
  index: number;
  count: number;
  busy: boolean;
  onMove: (by: -1 | 1) => void;
  readOnly: boolean;
}) {
  const [editing, setEditing] = useState(false);

  if (editing) {
    return (
      <li className="py-5">
        <SaveForm
          schema={updateSponsorSchema}
          send={(body) => api(`/events/${eventId}/sponsors/${item.id}`, { method: 'PATCH', body })}
          onSaved={() => setEditing(false)}
          actions={
            <Button type="button" variant="quiet" onClick={() => setEditing(false)}>
              Vazgeç
            </Button>
          }
        >
          {(errors) => <SponsorFields errors={errors} item={item} />}
        </SaveForm>
      </li>
    );
  }

  const details = [
    item.tier,
    KIND_LABELS[item.supportKind],
    item.amountKurus !== null && formatKurus(item.amountKurus),
  ].filter(Boolean);

  return (
    <li className="flex flex-wrap items-start gap-x-6 gap-y-3 py-4">
      <div className="min-w-0 flex-1">
        <p className="font-semibold wrap-anywhere">{item.name}</p>
        <p className="text-ink-soft">{details.join(' · ')}</p>
        {item.websiteUrl && <p className="text-ink-soft wrap-anywhere">{item.websiteUrl}</p>}
        {item.supportNote && (
          <p className="mt-1 max-w-prose whitespace-pre-line wrap-anywhere">{item.supportNote}</p>
        )}
      </div>
      <RowActions
        subject={item.name}
        index={index}
        count={count}
        busy={busy}
        onMove={onMove}
        onEdit={() => setEditing(true)}
        deletePath={`/events/${eventId}/sponsors/${item.id}`}
        deleteText="Sponsor etkinlik sayfasından kalkar. Bu işlem geri alınamaz."
        readOnly={readOnly}
      />
    </li>
  );
}

export function SponsorManager({
  eventId,
  items,
  readOnly,
}: {
  eventId: string;
  items: SponsorItem[];
  readOnly: boolean;
}) {
  const reorder = useReorder(
    `/events/${eventId}/sponsors/order`,
    items.map((item) => item.id),
  );

  return (
    <div className="grid max-w-2xl gap-10">
      <section aria-labelledby="sponsor-liste">
        <h3 id="sponsor-liste" className="text-xl font-bold">
          Sponsorlar
        </h3>
        {reorder.error && (
          <div className="mt-3">
            <Notice tone="danger">{reorder.error}</Notice>
          </div>
        )}
        {items.length === 0 ? (
          <div className="mt-3">
            <EmptyState title="Henüz sponsor eklenmedi">
              Sponsor eklenmezse sayfada Sponsorlar bölümü görünmez.
            </EmptyState>
          </div>
        ) : (
          <ol className="mt-3 divide-y divide-line border-y border-line">
            {items.map((item, index) => (
              <SponsorRow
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
        <section aria-labelledby="sponsor-yeni" className="grid gap-4">
          <h3 id="sponsor-yeni" className="text-xl font-bold">
            Yeni sponsor
          </h3>
          <SaveForm
            schema={sponsorSchema}
            resetKey={String(items.length)}
            submitLabel="Ekle"
            pendingLabel="Ekleniyor"
            savedMessage="Sponsor eklendi."
            send={(body) => api(`/events/${eventId}/sponsors`, { method: 'POST', body })}
          >
            {(errors) => <SponsorFields errors={errors} />}
          </SaveForm>
        </section>
      )}
    </div>
  );
}
