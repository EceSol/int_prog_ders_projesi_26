'use client';

import { useEffect, useState, useTransition } from 'react';
import { Button, EmptyState, Notice } from '@/components/ui';
import { api } from '@/lib/api';
import { formatDateTime } from '@/lib/time';

interface AccountSession {
  id: string;
  token: string;
  createdAt: string;
  expiresAt: string;
  userAgent?: string | null;
}

export function SessionList() {
  const [sessions, setSessions] = useState<AccountSession[]>();
  const [currentId, setCurrentId] = useState<string>();
  const [loadError, setLoadError] = useState('');
  const [reload, setReload] = useState(0);
  const [message, setMessage] = useState<{ ok: boolean; text: string }>();
  const [pending, start] = useTransition();

  useEffect(() => {
    let cancelled = false;
    async function load() {
      const [list, current] = await Promise.all([
        api<AccountSession[]>('/auth/list-sessions'),
        api<{ session: { id: string } } | null>('/auth/get-session'),
      ]);
      if (cancelled) return;
      if (!list.ok || !current.ok || !current.data) {
        setLoadError(
          !list.ok && list.error.code === 'SESSION_NOT_FRESH'
            ? 'Oturumlarını görmek için hesabından çıkıp yeniden giriş yap.'
            : 'Oturumlar yüklenemedi. Yeniden dene.',
        );
        return;
      }
      setCurrentId(current.data.session.id);
      setSessions(list.data);
    }
    function refresh() {
      setLoadError('');
      setMessage(undefined);
      setSessions(undefined);
      setReload((count) => count + 1);
    }
    void load();
    window.addEventListener('account-sessions-changed', refresh);
    return () => {
      cancelled = true;
      window.removeEventListener('account-sessions-changed', refresh);
    };
  }, [reload]);

  function revoke(session: AccountSession) {
    if (pending || !window.confirm('Bu cihazdaki oturum kapatılsın mı?')) return;
    setMessage(undefined);
    start(async () => {
      const response = await api<{ status: boolean }>('/auth/revoke-session', {
        method: 'POST',
        body: { token: session.token },
      });
      const ok = response.ok && response.data.status;
      if (ok) setSessions((items) => items?.filter((item) => item.id !== session.id));
      setMessage({ ok, text: ok ? 'Oturum kapatıldı.' : 'Oturum kapatılamadı. Yeniden dene.' });
    });
  }

  if (loadError)
    return (
      <>
        <Notice tone="danger">{loadError}</Notice>
        <Button
          className="justify-self-start"
          variant="quiet"
          onClick={() => {
            setLoadError('');
            setReload(reload + 1);
          }}
        >
          Yeniden dene
        </Button>
      </>
    );
  if (!sessions)
    return (
      <p role="status" className="text-ink-soft">
        Oturumlar yükleniyor…
      </p>
    );

  return (
    <>
      {message && <Notice tone={message.ok ? 'success' : 'danger'}>{message.text}</Notice>}
      {sessions.length === 0 ? (
        <EmptyState title="Açık oturum yok" />
      ) : (
        <ul className="divide-y divide-line border-y border-line">
          {sessions.map((session) => (
            <li key={session.id} className="grid min-w-0 gap-2 py-4">
              <p className="font-semibold">{session.id === currentId ? 'Bu oturum' : 'Diğer oturum'}</p>
              {session.userAgent && <p className="text-ink-soft wrap-anywhere">{session.userAgent}</p>}
              <p className="text-ink-soft">
                Açılış {formatDateTime(session.createdAt)} · Bitiş {formatDateTime(session.expiresAt)}
              </p>
              {session.id !== currentId && (
                <Button
                  variant="quiet"
                  className="justify-self-start"
                  disabled={pending}
                  onClick={() => revoke(session)}
                >
                  Oturumu kapat
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
