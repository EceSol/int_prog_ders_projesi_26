'use client';

import { PASSWORD_MIN, setPasswordWithTokenSchema } from '@gamejam/shared';
import Link from 'next/link';
import { type ReactNode, useEffect, useRef, useState, useSyncExternalStore } from 'react';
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
  // Süre dolduğunda gösterilen uyarıdan forma geri dönüldü mü?
  const [retrying, setRetrying] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  // Uyarıdan forma dönülünce odak parola kutusuna gelir; klavyeyle kullanan yerini kaybetmez.
  useEffect(() => {
    if (!retrying) return;
    const field = formRef.current?.elements.namedItem('password');
    if (field instanceof HTMLInputElement) field.focus();
  }, [retrying]);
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
  // Süre dolduysa parola kaydedilmiş olabilir: önce giriş önerilir. Kaydedilmediyse bağlantı hâlâ geçerlidir,
  // bu yüzden aynı bağlantıyla yeniden deneme yolu da açık kalır.
  if (error?.code === 'TIMEOUT' && !retrying) {
    return (
      <div className="mt-8 grid gap-5">
        <Notice tone="danger">
          Sunucu zamanında yanıt vermedi; parolan kaydedilmiş olabilir. Önce yeni parolanla giriş yapmayı
          dene.
        </Notice>
        <p className="flex flex-wrap gap-x-6 gap-y-3">
          <Link href="/giris" className={textLink}>
            Giriş yap
          </Link>
          <button type="button" onClick={() => setRetrying(true)} className={textLink}>
            Giriş olmadıysa bu bağlantıyla yeniden dene
          </button>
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
    <form
      ref={formRef}
      onSubmit={(event) => {
        setRetrying(false); // Yeni deneme de zaman aşımına uğrarsa uyarı yeniden gösterilir.
        void onSubmit(event);
      }}
      method="post"
      noValidate
      className="mt-3 grid gap-5"
    >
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
