'use client';

import { createUserSchema } from '@gamejam/shared';
import { useState } from 'react';
import { ActionForm } from '@/components/action-form';
import { SaveForm } from '@/components/save-form';
import { Field, TextArea } from '@/components/ui';
import { api } from '@/lib/api';
import type { AccountRow } from '@/lib/server-api';

export function CreateAccount() {
  const [created, setCreated] = useState(0);
  return (
    <SaveForm
      schema={createUserSchema}
      send={(body) => api('/admin/users', { method: 'POST', body })}
      resetKey={String(created)}
      onSaved={() => setCreated(created + 1)}
      submitLabel="Hesap aç"
      savedMessage="Hesap açıldı. Etkinleştirme e-postası gönderim sırasına alındı."
    >
      {(errors) => (
        <>
          <Field name="name" label="Ad soyad" error={errors.name} />
          <Field name="email" label="E-posta" type="email" error={errors.email} />
        </>
      )}
    </SaveForm>
  );
}

export function AccountActions({ user }: { user: AccountRow }) {
  const path = '/admin/users/' + user.id;
  const enable = user.status === 'disabled';
  const label = enable ? 'Etkinleştir' : 'Pasifleştir';

  return (
    <div className="grid gap-3">
      {user.status === 'pending' && (
        <ActionForm
          label="Etkinleştirme e-postasını yeniden gönder"
          request={() => ({
            path: path + '/activation',
            method: 'POST',
            success: 'Etkinleştirme e-postası gönderim sırasına alındı.',
          })}
        />
      )}
      <details key={user.status}>
        <summary className="w-fit cursor-pointer font-semibold">{label}</summary>
        <div className="mt-3">
          <ActionForm
            label={label}
            variant={enable ? 'primary' : 'danger'}
            request={(form) => ({
              path: path + '/active',
              method: 'PATCH',
              body: { active: enable, reason: form.get('reason') },
              confirm:
                user.name +
                (enable
                  ? ' adlı kişinin hesabı etkinleştirilsin mi?'
                  : ' adlı kişinin hesabı pasifleştirilsin ve oturumları kapatılsın mı?'),
              success: enable ? 'Hesap yeniden açıldı.' : 'Hesap pasifleştirildi.',
            })}
          >
            <TextArea name="reason" label="Gerekçe" rows={2} minLength={5} maxLength={500} required />
          </ActionForm>
        </div>
      </details>
    </div>
  );
}
