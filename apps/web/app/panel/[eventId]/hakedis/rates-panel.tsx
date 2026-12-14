'use client';

import { formatKurus, parseLiraToKurus, TRAINING_STAFF_ROLES } from '@gamejam/shared';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { z } from 'zod';
import { ConfirmButton } from '@/components/confirm-button';
import { TableScroll, td, th } from '@/components/data-table';
import { Button, EmptyState, Field, Notice, Select } from '@/components/ui';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { STAFF_ROLE_LABELS } from '@/lib/labels';
import type { EventStaffRow, RateCard, StaffRole, TrainingItem } from '@/lib/training-types';
import { useApiForm } from '@/lib/use-api-form';

const rateForm = z.object({
  role: z.enum(TRAINING_STAFF_ROLES, 'Rol seç'),
  userId: z.string(),
  trainingId: z.string(),
  hourly: z
    .string('Saatlik ücreti gir')
    .refine((value) => parseLiraToKurus(value) !== undefined, 'Ücreti 150 ya da 150,50 gibi yaz')
    .transform((value) => parseLiraToKurus(value) as number),
});

function scopeText(rate: RateCard): string {
  const who = rate.userName ?? `Tüm ${rate.role === 'instructor' ? 'eğitmenler' : 'yardımcılar'}`;
  return `${STAFF_ROLE_LABELS[rate.role]} · ${who} · ${rate.trainingTitle ?? 'tüm eğitimler'}`;
}

/**
 * Saatlik ücret tarifeleri. Öncelik: kişi + eğitim, kişi, eğitim, rol. Yeni tarife aynı kapsamdaki eskisini
 * kapatır (silmez); onaylanmış hakedişler eski ücretle kalır.
 */
export function RatesPanel({
  eventId,
  rates,
  trainings,
  people,
  canChange,
}: {
  eventId: string;
  rates: RateCard[];
  trainings: TrainingItem[];
  people: EventStaffRow[];
  canChange: boolean;
}) {
  const router = useRouter();
  const [formKey, setFormKey] = useState(0);
  const active = rates.filter((rate) => rate.retiredAt === null);
  const history = rates.filter((rate) => rate.retiredAt !== null);

  return (
    <>
      {active.length === 0 ? (
        <EmptyState title="Henüz tarife yok">
          Tarife olmadan hakediş onaylanamaz. Aşağıdan eğitmenler ve yardımcılar için saatlik ücret ekle.
        </EmptyState>
      ) : (
        <TableScroll label="Geçerli tarifeler">
          <table className="w-full min-w-[34rem]">
            <thead className="border-b border-line">
              <tr>
                <th className={th}>Kapsam</th>
                <th className={th}>Saatlik ücret</th>
                <th className={th}>Başlangıç</th>
                {canChange && <th className={th}>İşlem</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {active.map((rate) => (
                <tr key={rate.id}>
                  <td className={td}>{scopeText(rate)}</td>
                  <td className={`${td} font-semibold whitespace-nowrap`}>
                    {formatKurus(rate.hourlyRateKurus)}
                  </td>
                  <td className={`${td} whitespace-nowrap`}>{formatDate(rate.createdAt)}</td>
                  {canChange && (
                    <td className={td}>
                      <ConfirmButton
                        label="Kapat"
                        title="Tarife kapatılsın mı?"
                        confirmLabel="Evet, kapat"
                        pendingLabel="Kapatılıyor"
                        tone="danger"
                        onConfirm={() =>
                          api(`/events/${eventId}/rates/${rate.id}/retire`, { method: 'POST', body: {} })
                        }
                        onDone={() => router.refresh()}
                      >
                        Bu kapsamda yeni onaylar için tarife kalmaz; daha geniş bir tarife varsa o uygulanır.
                        Onaylanmış hakedişler değişmez.
                      </ConfirmButton>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      )}

      {history.length > 0 && (
        <details className="mt-4">
          <summary className="font-semibold">Kapanan tarifeler ({history.length})</summary>
          <ul className="mt-2 grid gap-1.5 text-[0.9375rem] text-ink-soft">
            {history.map((rate) => (
              <li key={rate.id}>
                {scopeText(rate)} · {formatKurus(rate.hourlyRateKurus)} · {formatDate(rate.createdAt)} –{' '}
                {formatDate(rate.retiredAt!)}
              </li>
            ))}
          </ul>
        </details>
      )}

      {canChange && (
        <RateForm
          key={formKey}
          eventId={eventId}
          trainings={trainings}
          people={people}
          onDone={() => {
            setFormKey((value) => value + 1);
            router.refresh();
          }}
        />
      )}
    </>
  );
}

function RateForm({
  eventId,
  trainings,
  people,
  onDone,
}: {
  eventId: string;
  trainings: TrainingItem[];
  people: EventStaffRow[];
  onDone: () => void;
}) {
  const { onSubmit, pending, error, fields } = useApiForm({
    schema: rateForm,
    send: (form) =>
      api(`/events/${eventId}/rates`, {
        method: 'POST',
        body: {
          role: form.role,
          userId: form.userId || null,
          trainingId: form.trainingId || null,
          hourlyRateKurus: form.hourly,
        },
      }),
    onSuccess: () => onDone(),
  });
  return (
    <form onSubmit={onSubmit} method="post" noValidate className="mt-6 grid max-w-2xl gap-5">
      <h3 className="text-lg font-bold">Yeni tarife</h3>
      <p className="text-ink-soft">
        Kişi ve eğitim boş bırakılırsa tarife o roldeki herkese uygulanır. Kişi ve eğitim seçilirse o kişinin
        o eğitimdeki ücreti olur; en özel tarife kazanır. Aynı kapsamdaki eski tarife kapanır.
      </p>
      {error && <Notice tone="danger">{error.message}</Notice>}
      <div className="grid gap-5 sm:grid-cols-2">
        <Select
          name="role"
          label="Rol"
          placeholder="Rol seç"
          options={TRAINING_STAFF_ROLES.map((role) => ({ value: role, label: STAFF_ROLE_LABELS[role] }))}
          error={fields.role}
        />
        <Field
          name="hourly"
          label="Saatlik ücret (TL)"
          inputMode="decimal"
          placeholder="150,00"
          autoComplete="off"
          error={fields.hourly ?? fields.hourlyRateKurus}
        />
        <Select
          name="userId"
          label="Kişi"
          placeholder="Tüm kişiler"
          options={people
            .filter((person) => person.role === 'instructor' || person.role === 'assistant')
            .map((person) => ({
              value: person.userId,
              label: `${person.name} (${STAFF_ROLE_LABELS[person.role as StaffRole]})`,
            }))}
          error={fields.userId}
        />
        <Select
          name="trainingId"
          label="Eğitim"
          placeholder="Tüm eğitimler"
          options={trainings.map((training) => ({ value: training.id, label: training.title }))}
          error={fields.trainingId}
        />
      </div>
      <div>
        <Button type="submit" variant="quiet" pending={pending} pendingLabel="Ekleniyor">
          Tarifeyi ekle
        </Button>
      </div>
    </form>
  );
}
