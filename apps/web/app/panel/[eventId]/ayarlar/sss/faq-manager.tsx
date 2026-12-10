'use client';

import { faqSchema, updateFaqSchema } from '@gamejam/shared';
import { useState } from 'react';
import { RowActions } from '@/components/row-actions';
import { SaveForm } from '@/components/save-form';
import { Button, EmptyState, Field, Notice, TextArea } from '@/components/ui';
import { api } from '@/lib/api';
import type { FaqItem } from '@/lib/server-api';
import { useReorder } from '@/lib/use-reorder';

function FaqFields({ errors, item }: { errors: Record<string, string>; item?: FaqItem }) {
  return (
    <>
      <Field name="question" label="Soru" defaultValue={item?.question} error={errors.question} />
      <TextArea name="answer" label="Cevap" rows={4} defaultValue={item?.answer} error={errors.answer} />
    </>
  );
}

function FaqRow({
  eventId,
  item,
  index,
  count,
  busy,
  onMove,
  readOnly,
}: {
  eventId: string;
  item: FaqItem;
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
          schema={updateFaqSchema}
          send={(body) => api(`/events/${eventId}/faqs/${item.id}`, { method: 'PATCH', body })}
          onSaved={() => setEditing(false)}
          actions={
            <Button type="button" variant="quiet" onClick={() => setEditing(false)}>
              Vazgeç
            </Button>
          }
        >
          {(errors) => <FaqFields errors={errors} item={item} />}
        </SaveForm>
      </li>
    );
  }

  return (
    <li className="flex flex-wrap items-start gap-x-6 gap-y-3 py-4">
      <div className="min-w-0 flex-1">
        <p className="font-semibold wrap-anywhere">{item.question}</p>
        <p className="mt-1 max-w-prose whitespace-pre-line text-ink-soft wrap-anywhere">{item.answer}</p>
      </div>
      <RowActions
        subject={item.question}
        index={index}
        count={count}
        busy={busy}
        onMove={onMove}
        onEdit={() => setEditing(true)}
        deletePath={`/events/${eventId}/faqs/${item.id}`}
        deleteText="Soru ve cevabı etkinlik sayfasından kalkar. Bu işlem geri alınamaz."
        readOnly={readOnly}
      />
    </li>
  );
}

export function FaqManager({
  eventId,
  items,
  readOnly,
}: {
  eventId: string;
  items: FaqItem[];
  readOnly: boolean;
}) {
  const reorder = useReorder(
    `/events/${eventId}/faqs/order`,
    items.map((item) => item.id),
  );

  return (
    <div className="grid max-w-2xl gap-10">
      <section aria-labelledby="sss-liste">
        <h3 id="sss-liste" className="text-xl font-bold">
          Sorular
        </h3>
        {reorder.error && (
          <div className="mt-3">
            <Notice tone="danger">{reorder.error}</Notice>
          </div>
        )}
        {items.length === 0 ? (
          <div className="mt-3">
            <EmptyState title="Henüz soru eklenmedi">
              Soru eklenmezse sayfada Sık sorulan sorular bölümü görünmez.
            </EmptyState>
          </div>
        ) : (
          <ol className="mt-3 divide-y divide-line border-y border-line">
            {items.map((item, index) => (
              <FaqRow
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
        <section aria-labelledby="sss-yeni" className="grid gap-4">
          <h3 id="sss-yeni" className="text-xl font-bold">
            Yeni soru
          </h3>
          <SaveForm
            schema={faqSchema}
            resetKey={String(items.length)}
            submitLabel="Ekle"
            pendingLabel="Ekleniyor"
            savedMessage="Soru eklendi."
            send={(body) => api(`/events/${eventId}/faqs`, { method: 'POST', body })}
          >
            {(errors) => <FaqFields errors={errors} />}
          </SaveForm>
        </section>
      )}
    </div>
  );
}
