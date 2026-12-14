'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { z } from 'zod';
import { ConfirmButton } from '@/components/confirm-button';
import { Button, EmptyState, Notice, Select } from '@/components/ui';
import { api } from '@/lib/api';
import { STAFF_ROLE_LABELS } from '@/lib/labels';
import type { EventStaffRow, StaffMember, StaffRole } from '@/lib/training-types';
import { useApiForm } from '@/lib/use-api-form';

const formSchema = z.object({
  who: z
    .string('Bir kişi seç')
    .min(3, 'Bir kişi seç')
    .transform((value) => {
      const [userId = '', role = ''] = value.split(':');
      return { userId, role };
    }),
});

/** Eğitimin ekibi. Kişi eklemek ve çıkarmak organizatöre aittir; kişi etkinlikte o role sahip olmalıdır. */
export function StaffPanel({
  eventId,
  trainingId,
  staff,
  candidates,
  canEdit,
}: {
  eventId: string;
  trainingId: string;
  staff: StaffMember[];
  /** Etkinlik ekibi (yalnızca organizatör okuyabilir); eğitmen ve yardımcı rolündekiler seçilebilir. */
  candidates: EventStaffRow[];
  canEdit: boolean;
}) {
  const router = useRouter();
  const [formKey, setFormKey] = useState(0);
  const taken = new Set(staff.map((member) => member.userId));
  const options = candidates
    .filter(
      (person) => (person.role === 'instructor' || person.role === 'assistant') && !taken.has(person.userId),
    )
    .map((person) => ({
      value: `${person.userId}:${person.role}`,
      label: `${person.name} (${STAFF_ROLE_LABELS[person.role as StaffRole]})`,
    }));

  return (
    <>
      {staff.length === 0 ? (
        <EmptyState title="Bu eğitime henüz kimse atanmamış">
          {canEdit
            ? 'Aşağıdan eğitmen ya da yardımcı ekle. Atanan kişinin hakediş satırı otomatik açılır.'
            : 'Organizatör ekibi atayınca burada görünür.'}
        </EmptyState>
      ) : (
        <ul className="grid gap-2">
          {staff.map((member) => (
            <li
              key={member.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-control border border-line bg-surface px-4 py-2.5"
            >
              <span>
                <span className="font-semibold">{member.name}</span>
                <span className="text-ink-soft"> · {STAFF_ROLE_LABELS[member.role]}</span>
              </span>
              {canEdit && (
                <ConfirmButton
                  label="Çıkar"
                  title={`${member.name} ekipten çıkarılsın mı?`}
                  confirmLabel="Evet, çıkar"
                  pendingLabel="Çıkarılıyor"
                  tone="danger"
                  onConfirm={() =>
                    api(`/events/${eventId}/trainings/${trainingId}/staff/${member.id}`, { method: 'DELETE' })
                  }
                  onDone={() => router.refresh()}
                >
                  Kişinin bu eğitimdeki henüz işlenmemiş hakediş satırı da silinir. Süre girilmiş ya da
                  onaylanmış bir hakediş varsa çıkarma reddedilir.
                </ConfirmButton>
              )}
            </li>
          ))}
        </ul>
      )}
      {canEdit && (
        <AssignForm
          key={formKey}
          eventId={eventId}
          trainingId={trainingId}
          options={options}
          onDone={() => {
            setFormKey((value) => value + 1);
            router.refresh();
          }}
        />
      )}
    </>
  );
}

function AssignForm({
  eventId,
  trainingId,
  options,
  onDone,
}: {
  eventId: string;
  trainingId: string;
  options: { value: string; label: string }[];
  onDone: () => void;
}) {
  const { onSubmit, pending, error, fields } = useApiForm({
    schema: formSchema,
    send: (body) =>
      api(`/events/${eventId}/trainings/${trainingId}/staff`, { method: 'POST', body: body.who }),
    onSuccess: () => onDone(),
  });

  if (options.length === 0) {
    return (
      <p className="mt-4 text-ink-soft">
        Atanabilecek eğitmen ya da yardımcı kalmadı. Yeni biri için etkinliğin Ekip bölümünden rol ver.
      </p>
    );
  }
  return (
    <form onSubmit={onSubmit} method="post" noValidate className="mt-5 grid max-w-md gap-4">
      {error && <Notice tone="danger">{error.message}</Notice>}
      <Select
        name="who"
        label="Ekibe kişi ekle"
        placeholder="Kişi seç"
        options={options}
        error={fields.who}
      />
      <div>
        <Button type="submit" variant="quiet" pending={pending} pendingLabel="Ekleniyor">
          Ekibe ekle
        </Button>
      </div>
    </form>
  );
}
