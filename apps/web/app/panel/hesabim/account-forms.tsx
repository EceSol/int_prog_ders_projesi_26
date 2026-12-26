'use client';

import { PASSWORD_MAX, PASSWORD_MIN, passwordSchema, updateProfileSchema } from '@gamejam/shared';
import { useState } from 'react';
import { z } from 'zod';
import { SaveForm } from '@/components/save-form';
import { Field, TextArea } from '@/components/ui';
import { api } from '@/lib/api';
import type { Me } from '@/lib/server-api';

export function ProfileForm({ me }: { me: Pick<Me, 'name' | 'phone' | 'bio'> }) {
  return (
    <SaveForm schema={updateProfileSchema} send={(body) => api('/me', { method: 'PATCH', body })}>
      {(errors) => (
        <>
          <Field
            name="name"
            label="Ad soyad"
            autoComplete="name"
            defaultValue={me.name}
            error={errors.name}
          />
          <Field
            name="phone"
            label="Telefon"
            type="tel"
            autoComplete="tel"
            defaultValue={me.phone ?? ''}
            error={errors.phone}
            hint="Boş bırakabilirsin."
          />
          <TextArea
            name="bio"
            label="Hakkında"
            rows={3}
            maxLength={500}
            defaultValue={me.bio ?? ''}
            error={errors.bio}
            hint="Boş bırakabilirsin."
          />
        </>
      )}
    </SaveForm>
  );
}

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Eski parolanı gir.').max(PASSWORD_MAX),
  newPassword: passwordSchema,
});

export function PasswordForm() {
  const [version, setVersion] = useState(0);
  return (
    <SaveForm
      schema={changePasswordSchema}
      send={async (body) => {
        const result = await api('/auth/change-password', {
          method: 'POST',
          body: { ...body, revokeOtherSessions: true },
        });
        if (!result.ok && result.error.code === 'INVALID_PASSWORD') {
          return {
            ok: false,
            error: { ...result.error, fields: { currentPassword: 'Eski parola hatalı.' } },
          };
        }
        return result;
      }}
      resetKey={String(version)}
      onSaved={() => {
        setVersion(version + 1);
        window.dispatchEvent(new Event('account-sessions-changed'));
      }}
      submitLabel="Parolayı değiştir"
      savedMessage="Parolan değiştirildi. Diğer oturumların kapatıldı."
    >
      {(errors) => (
        <>
          <Field
            name="currentPassword"
            label="Eski parola"
            type="password"
            autoComplete="current-password"
            error={errors.currentPassword}
          />
          <Field
            name="newPassword"
            label="Yeni parola"
            type="password"
            autoComplete="new-password"
            error={errors.newPassword}
            hint={PASSWORD_MIN + '–' + PASSWORD_MAX + ' karakter kullan.'}
          />
        </>
      )}
    </SaveForm>
  );
}
