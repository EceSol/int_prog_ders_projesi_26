'use client';

import Link from 'next/link';
import { useState, useSyncExternalStore } from 'react';
import { Button, Notice, textLink } from '@/components/ui';
import { api } from '@/lib/api';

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

export function ConfirmSignIn() {
  const token = useHashToken();
  // key: aynı sekmede yeni bir bağlantı açılırsa öncekinin hatası ekranda kalmaz.
  return <TokenSignIn key={token} token={token} />;
}

/**
 * Bağlantıyı açmak jetonu harcamaz: giriş, kişi düğmeye basınca yapılır. Böylece bağlantıları önceden açan
 * e-posta tarayıcıları ve sayfayı iki kez çizen geliştirme araçları tek kullanımlık jetonu yakamaz.
 */
function TokenSignIn({ token }: { token: string | undefined }) {
  const [state, setState] = useState<{
    status: 'idle' | 'pending' | 'done';
    code?: string;
    message?: string;
  }>({
    status: 'idle',
  });

  async function signIn() {
    setState({ status: 'pending' });
    const result = await api('/auth/sign-in/applicant', { method: 'POST', body: { token } });
    if (result.ok) {
      setState({ status: 'done' });
      // Tam sayfa geçişi: önceki kişiden kalan hiçbir önbellek yeni oturuma taşınmaz.
      window.location.assign('/basvuru');
      return;
    }
    setState({ status: 'idle', code: result.error.code, message: result.error.message });
  }

  // undefined: sunucuda henüz bilinmiyor. Kısa ya da boş: bağlantı eksik kopyalanmış.
  const isBroken = token !== undefined && token.length < 20;
  if (isBroken || state.code === 'TOKEN_INVALID') {
    return (
      <div className="mt-8 grid gap-5">
        <Notice tone="danger">
          {isBroken
            ? 'Bu bağlantı eksik görünüyor. E-postadaki bağlantının tamamını aç.'
            : 'Bu bağlantı daha önce kullanılmış ya da süresi dolmuş.'}
        </Notice>
        <p>
          <Link href="/basvuru" className={textLink}>
            Yeni giriş bağlantısı iste
          </Link>
        </p>
      </div>
    );
  }

  if (state.code === 'TIMEOUT') {
    return (
      <div className="mt-8 grid gap-5">
        <Notice tone="danger">
          Sunucu zamanında yanıt vermedi; giriş yapılmış olabilir. Başvurularım sayfasını açmayı dene.
        </Notice>
        <p>
          <Link href="/basvuru" className={textLink}>
            Başvurularım
          </Link>
        </p>
      </div>
    );
  }

  return (
    <div className="mt-3 grid gap-5">
      <p className="max-w-prose text-ink-soft">
        Başvurunu doldurmak ya da durumunu görmek için giriş yap. Bağlantı tek kullanımlıktır.
      </p>
      {state.message && <Notice tone="danger">{state.message}</Notice>}
      <Button
        type="button"
        onClick={signIn}
        pending={state.status !== 'idle'}
        pendingLabel="Giriş yapılıyor"
        disabled={token === undefined}
        className="min-h-12 w-full"
      >
        Giriş yap
      </Button>
    </div>
  );
}
