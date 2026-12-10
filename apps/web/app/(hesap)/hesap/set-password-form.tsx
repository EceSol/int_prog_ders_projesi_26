'use client';

import { PASSWORD_MIN, setPasswordWithTokenSchema } from '@gamejam/shared';
import Link from 'next/link';
import { type ReactNode, useState, useSyncExternalStore } from 'react';
import { PasswordField } from '@/components/password-field';
import { Button, Notice, textLink } from '@/components/ui';
import { api } from '@/lib/api';
import { useApiForm } from '@/lib/use-api-form';

/** Jeton adresin # sonrasındadır; tarayıcı o kısmı hiçbir sunucuya göndermez, bu yüzden yalnızca burada okunur. */
function useHashToken(): string | undefined {
  return useSyncExternalStore(
    (onChange) => {
      window.addEventListener('hashchange', onChange);
      return () => window.removeEventListener('hashchange', onChange);
    },
    () => window.location.hash.slice(1),
    () => undefined,
  );
}

interface Props {
  endpoint: '/account/activate' | '/account/password-reset/confirm';
  intro: string;
  submitLabel: string;
  doneMessage: string;
  /** Bağlantı geçersizse kişinin yapabileceği şey. */
  recovery: ReactNode;
}

export function SetPasswordForm(props: Props) {
  const token = useHashToken();
  // key: aynı sekmede yeni bir bağlantı açılırsa öncekinin sonucu ekranda kalmaz.
  return <TokenForm key={token} token={token} {...props} />;
}

function TokenForm({
  token,
  endpoint,
  intro,
  submitLabel,
  doneMessage,
  recovery,
}: Props & { token: string | undefined }) {
  const [done, setDone] = useState(false);
  const { onSubmit, pending, error, fields } = useApiForm({
    schema: setPasswordWithTokenSchema,
    extra: { token },
    send: (body) => api(endpoint, { method: 'POST', body }),
    onSuccess: () => setDone(true),
  });

  if (done) {
    return (
      <div className="mt-8 grid gap-5">
        <Notice tone="success">{doneMessage}</Notice>
        <p>
          <Link href="/giris" className={textLink}>
            Giriş yap
          </Link>
        </p>
      </div>
    );
  }

  // undefined: sunucuda henüz bilinmiyor. Boş ya da bozuk: bağlantı eksik kopyalanmış.
  const isBroken = token !== undefined && !setPasswordWithTokenSchema.shape.token.safeParse(token).success;
  // Süre dolduysa parola kaydedilmiş olabilir; aynı bağlantıyla yeniden denemek "kullanılmış" hatası verir.
  if (error?.code === 'TIMEOUT') {
    return (
      <div className="mt-8 grid gap-5">
        <Notice tone="danger">
          Sunucu zamanında yanıt vermedi; parolan kaydedilmiş olabilir. Önce yeni parolanla giriş yapmayı
          dene.
        </Notice>
        <p>
          <Link href="/giris" className={textLink}>
            Giriş yap
          </Link>
        </p>
      </div>
    );
  }

  if (isBroken || error?.code === 'TOKEN_INVALID') {
    return (
      <div className="mt-8 grid gap-5">
        <Notice tone="danger">
          {isBroken
            ? 'Bu bağlantı eksik görünüyor. E-postadaki bağlantının tamamını aç.'
            : 'Bu bağlantı daha önce kullanılmış ya da süresi dolmuş.'}
        </Notice>
        <p>{recovery}</p>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} method="post" noValidate className="mt-3 grid gap-5">
      <p className="mb-3 text-ink-soft">{intro}</p>
      {error && <Notice tone="danger">{error.message}</Notice>}
      <PasswordField
        name="password"
        label="Yeni parola"
        autoComplete="new-password"
        hint={`En az ${PASSWORD_MIN} karakter. Birkaç kelimelik bir cümle hem güçlü hem akılda kalıcıdır.`}
        error={fields.password}
      />
      <Button type="submit" pending={pending} pendingLabel="Kaydediliyor" className="min-h-12 w-full">
        {submitLabel}
      </Button>
    </form>
  );
}
