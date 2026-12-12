'use client';

import { signInSchema } from '@gamejam/shared';
import { PasswordField } from '@/components/password-field';
import { Button, Field, Notice } from '@/components/ui';
import { api } from '@/lib/api';
import { useApiForm } from '@/lib/use-api-form';

export function SignInForm({ next }: { next?: string }) {
  const { onSubmit, pending, error, fields } = useApiForm({
    schema: signInSchema,
    send: (body) => api('/auth/sign-in/email', { method: 'POST', body }),
    onSuccess: () => {
      // Tam sayfa geçişi: önceki kişiden kalan hiçbir önbellek yeni oturuma taşınmaz.
      window.location.assign(next ?? '/panel');
      return true;
    },
  });

  return (
    // method="post": betik yüklenmeden gönderilirse parola adres çubuğuna yazılmaz.
    <form onSubmit={onSubmit} method="post" noValidate className="mt-8 grid gap-5">
      {error && <Notice tone="danger">{error.message}</Notice>}
      <Field
        name="email"
        label="E-posta"
        type="email"
        autoComplete="username"
        inputMode="email"
        error={fields.email}
      />
      <PasswordField name="password" label="Parola" autoComplete="current-password" error={fields.password} />
      <Button type="submit" pending={pending} pendingLabel="Giriş yapılıyor" className="min-h-12 w-full">
        Giriş yap
      </Button>
    </form>
  );
}
