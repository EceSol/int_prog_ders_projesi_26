'use client';

import Link from 'next/link';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { Button, buttonClass, Notice } from '@/components/ui';
import { api } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { ATTENDANCE_STATUS_LABELS } from '@/lib/labels';
import type { AttendanceStatus } from '@/lib/training-types';

const STORAGE_KEY = 'yoklama-jeton';
const SIGN_IN_HREF = '/giris?sonra=%2Fyoklama';

interface ScanResult {
  status: AttendanceStatus;
  sessionTitle: string;
  trainingTitle: string;
  recordedAt: string;
}

type Outcome = { kind: 'done'; result: ScanResult } | { kind: 'failed'; code: string; message: string };

/** Jeton adresin # kısmında gelir (sunucuya ve günlüklere gitmez); giriş yapılırken kaybolmasın diye saklanır. */
function readToken(): string | null {
  const hash = window.location.hash.slice(1);
  if (hash) return hash;
  try {
    return window.sessionStorage.getItem(STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
}
const subscribe = (notify: () => void) => {
  window.addEventListener('hashchange', notify);
  return () => window.removeEventListener('hashchange', notify);
};
/** Sunucuda adresin # kısmı bilinmez: null "henüz okunmadı" demektir, hata gösterilmez. */
const unknownToken = () => null;

function forgetToken() {
  try {
    window.sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // Saklama kapalıysa silinecek bir şey yok.
  }
}

const FAILURE_TITLES: Record<string, string> = {
  CONFLICT: 'Yoklaman zaten alınmış',
  DEADLINE_PASSED: 'QR kodunun süresi doldu',
  INVALID_STATE: 'Yoklama şu an açık değil',
  FORBIDDEN: 'Yoklama verilemedi',
  TOKEN_INVALID: 'QR kodu geçersiz',
};

export function ScanPanel({ signedIn }: { signedIn: boolean }) {
  const token = useSyncExternalStore(subscribe, readToken, unknownToken);
  const [sending, setSending] = useState(false);
  const [outcome, setOutcome] = useState<Outcome>();

  // Jeton adres çubuğunda ve tarayıcı geçmişinde kalmasın: saklayıp adresten sileriz.
  useEffect(() => {
    const hash = window.location.hash.slice(1);
    if (!hash) return;
    try {
      window.sessionStorage.setItem(STORAGE_KEY, hash);
    } catch {
      return; // Saklanamıyorsa jeton adreste kalır; silersek kaybolur.
    }
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }, []);

  async function join() {
    if (sending || !token) return;
    setSending(true);
    const result = await api<ScanResult>('/attendance/scan', { method: 'POST', body: { token } });
    setSending(false);
    if (result.ok) {
      forgetToken();
      setOutcome({ kind: 'done', result: result.data });
      return;
    }
    if (result.error.code === 'UNAUTHENTICATED') {
      window.location.assign(SIGN_IN_HREF); // Jeton saklı; girişten sonra bu sayfaya dönülür.
      return;
    }
    // Ağ ya da sunucu hatasında jeton saklı kalır, aynı kodla yeniden denenebilir.
    if (!['NETWORK', 'TIMEOUT', 'INTERNAL', 'RATE_LIMITED'].includes(result.error.code)) forgetToken();
    setOutcome({ kind: 'failed', code: result.error.code, message: result.error.message });
  }

  if (outcome?.kind === 'done') {
    const { result } = outcome;
    return (
      <div className="mt-6 grid gap-4">
        <Notice tone="success">
          <p className="text-xl font-bold">Yoklaman alındı</p>
          <p className="mt-1">
            {ATTENDANCE_STATUS_LABELS[result.status]} olarak kaydedildin.
            {result.status === 'late' && ' Eğitime başlangıç saatinden sonra geldin.'}
          </p>
        </Notice>
        <p className="text-ink-soft">
          {result.trainingTitle} · {result.sessionTitle}
          <br />
          <time dateTime={result.recordedAt}>{formatDateTime(result.recordedAt)}</time>
        </p>
      </div>
    );
  }

  if (token === null && !outcome) return <p className="mt-6 text-ink-soft">Yoklama hazırlanıyor…</p>;

  if (!token && !outcome) {
    return (
      <div className="mt-6 grid gap-4">
        <Notice tone="danger">
          Bu sayfa eğitmenin gösterdiği QR kodunu telefonunun kamerasıyla okutunca açılır. Kod bulunamadı;
          ekrandaki QR kodunu yeniden okut.
        </Notice>
      </div>
    );
  }

  const retry =
    outcome?.kind === 'failed' && ['NETWORK', 'TIMEOUT', 'INTERNAL', 'RATE_LIMITED'].includes(outcome.code);
  return (
    <div className="mt-6 grid gap-5">
      {outcome?.kind === 'failed' && (
        <Notice tone="danger">
          <p className="text-lg font-bold">{FAILURE_TITLES[outcome.code] ?? 'Yoklama alınamadı'}</p>
          <p className="mt-1">{outcome.message}</p>
        </Notice>
      )}
      {(!outcome || retry) && (
        <>
          <p className="text-ink-soft">
            Eğitmenin gösterdiği QR kodunu okuttun. Yoklamanın alınması için aşağıdaki düğmeye bas.
          </p>
          {signedIn ? (
            <Button
              onClick={() => void join()}
              pending={sending}
              pendingLabel="Gönderiliyor"
              className="min-h-12 w-full"
            >
              Yoklamaya katıl
            </Button>
          ) : (
            <>
              <p>Yoklama vermek için hesabınla giriş yapmalısın. Giriş yapınca bu sayfaya dönersin.</p>
              <Link href={SIGN_IN_HREF} className={`${buttonClass('primary')} min-h-12 w-full`}>
                Giriş yap
              </Link>
            </>
          )}
        </>
      )}
    </div>
  );
}
