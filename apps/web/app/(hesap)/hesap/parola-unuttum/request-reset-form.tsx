'use client';

import { requestPasswordResetSchema } from '@gamejam/shared';
import { useState } from 'react';
import { Button, Field, Notice } from '@/components/ui';
import { api } from '@/lib/api';
import { useApiForm } from '@/lib/use-api-form';

export function RequestResetForm() {
  const [sentTo, setSentTo] = useState<string>();
  const { onSubmit, pending, error, fields } = useApiForm({
    schema: requestPasswordResetSchema,
    send: async (body) => {
      setSentTo(undefined);
      const result = await api('/account/password-reset', { method: 'POST', body });
      if (result.ok) setSentTo(body.email);
      return result;
    },
  });

  return (
    <form onSubmit={onSubmit} method="post" noValidate className="mt-8 grid gap-5">
      {error && <Notice tone="danger">{error.message}</Notice>}
      {sentTo && (
        // Hesabın var olup olmadığı bilerek söylenmez.
        <Notice tone="success">
          <strong className="wrap-anywhere">{sentTo}</strong> adresine kayıtlı bir hesap varsa bağlantı yola
          çıktı. Bağlantı 30 dakika geçerli. Gelmediyse istenmeyen klasörüne bak.
        </Notice>
      )}
      <Field
        name="email"
        label="E-posta"
        type="email"
        autoComplete="username"
        inputMode="email"
        error={fields.email}
      />
      <Button type="submit" pending={pending} pendingLabel="Gönderiliyor" className="min-h-12 w-full">
        {sentTo ? 'Yeniden gönder' : 'Bağlantı gönder'}
      </Button>
    </form>
  );
}
