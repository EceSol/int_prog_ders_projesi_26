'use client';

import { useState } from 'react';
import { api } from '@/lib/api';

export function SignOutButton() {
  const [state, setState] = useState<'idle' | 'pending' | 'failed'>('idle');

  async function signOut() {
    setState('pending');
    const result = await api('/auth/sign-out', { method: 'POST', body: {} });
    if (result.ok) return window.location.assign('/giris');
    // Süre dolduysa çıkış sunucuda yapılmış olabilir: oturuma bakılır. Kapanmışsa giriş sayfasına gidilir,
    // açıksa (ya da öğrenilemiyorsa) kişi çıkışın tamamlanmadığını görür.
    if (result.error.code === 'TIMEOUT') {
      const session = await api('/me');
      if (!session.ok && session.error.code === 'UNAUTHENTICATED') return window.location.assign('/giris');
    }
    setState('failed');
  }

  return (
    <>
      <button
        type="button"
        onClick={signOut}
        disabled={state === 'pending'}
        className="min-h-11 font-semibold underline decoration-1 underline-offset-4 outline-offset-4 hover:decoration-2 focus-visible:outline-knot-yellow disabled:opacity-70"
      >
        Çıkış yap
      </button>
      {state === 'failed' && (
        <span role="alert" className="basis-full text-knot-yellow">
          Çıkış yapılamadı, oturumun hâlâ açık. Yeniden dene.
        </span>
      )}
    </>
  );
}
