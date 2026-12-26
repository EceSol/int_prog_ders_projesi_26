'use client';

import { ASSIGNABLE_EVENT_ROLES, EVENT_ROLE_LABELS, inviteStaffSchema } from '@gamejam/shared';
import { ActionForm } from '@/components/action-form';
import { SaveForm } from '@/components/save-form';
import { EmptyState, Field, Select, TextArea } from '@/components/ui';
import { api } from '@/lib/api';
import { USER_STATUS_LABELS } from '@/lib/labels';
import type { EventStaffRow } from '@/lib/server-api';

const ROLES = ASSIGNABLE_EVENT_ROLES.map((value) => ({ value, label: EVENT_ROLE_LABELS[value] }));

export function StaffManager({
  eventId,
  items,
  readOnly,
}: {
  eventId: string;
  items: EventStaffRow[];
  readOnly: boolean;
}) {
  const path = '/events/' + eventId + '/staff';

  return (
    <div className="mt-6 grid max-w-2xl gap-10">
      {items.length === 0 ? (
        <EmptyState title="Henüz ekip üyesi yok" />
      ) : (
        <ul className="divide-y divide-line border-y border-line">
          {items.map((item) => (
            <li key={item.id} className="grid min-w-0 gap-3 py-4">
              <div className="wrap-anywhere">
                <p className="font-semibold">{item.name}</p>
                <p className="text-ink-soft">{item.email}</p>
                <p className="text-ink-soft">
                  {EVENT_ROLE_LABELS[item.role]} · {USER_STATUS_LABELS[item.status]}
                </p>
              </div>
              {!readOnly && (
                <details>
                  <summary className="w-fit cursor-pointer font-semibold">Rolü kaldır</summary>
                  <div className="mt-3">
                    <ActionForm
                      label="Rolü kaldır"
                      variant="danger"
                      request={(form) => ({
                        path: path + '/' + item.id,
                        method: 'DELETE',
                        body: { reason: form.get('reason') },
                        confirm:
                          item.name +
                          ' adlı kişinin ' +
                          EVENT_ROLE_LABELS[item.role] +
                          ' rolü kaldırılsın mı?',
                      })}
                    >
                      <TextArea
                        name="reason"
                        label="Gerekçe"
                        rows={2}
                        minLength={5}
                        maxLength={500}
                        required
                      />
                    </ActionForm>
                  </div>
                </details>
              )}
            </li>
          ))}
        </ul>
      )}
      {!readOnly && (
        <section aria-labelledby="rol-ver" className="grid gap-4">
          <h2 id="rol-ver" className="text-xl font-bold">
            Rol ver
          </h2>
          <SaveForm
            schema={inviteStaffSchema}
            send={(body) => api(path, { method: 'POST', body })}
            submitLabel="Rol ver"
            savedMessage="Rol verildi."
            resetKey={String(items.length)}
          >
            {(errors) => (
              <>
                <Field name="name" label="Ad soyad" error={errors.name} />
                <Field
                  name="email"
                  label="E-posta"
                  type="email"
                  error={errors.email}
                  hint="Hesabı olmayan kişiye etkinleştirme bağlantısı gönderilir."
                />
                <Select name="role" label="Rol" options={ROLES} placeholder="Rol seç" error={errors.role} />
              </>
            )}
          </SaveForm>
        </section>
      )}
    </div>
  );
}
