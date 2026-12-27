'use client';
import { useState, useTransition, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import { Button, Notice } from '@/components/ui';

type Request = {
  path: string;
  method: 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  confirm?: string;
  success?: string;
};
export function ActionForm({
  request,
  label,
  children,
  variant = 'quiet',
  reset = false,
}: {
  /** Sunucu bileşeni işlev geçiremez; formu olmayan işlemde istek doğrudan verilir. */
  request: Request | ((data: FormData) => Request);
  label: string;
  children?: ReactNode;
  variant?: 'primary' | 'quiet' | 'danger';
  reset?: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [message, setMessage] = useState<{ ok: boolean; text: string }>();
  return (
    <form
      className="grid min-w-0 gap-3"
      onChange={() => setMessage(undefined)}
      onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const { path, method, body, confirm, success } =
          typeof request === 'function' ? request(new FormData(form)) : request;
        if (pending || (confirm && !window.confirm(confirm))) return;
        setMessage(undefined);
        start(async () => {
          const response = await api(path, { method, body });
          if (!response.ok) {
            setMessage({
              ok: false,
              text: [response.error.message, ...new Set(Object.values(response.error.fields))].join(' '),
            });
            return;
          }
          if (reset) form.reset();
          setMessage({ ok: true, text: success ?? 'Kaydedildi.' });
          router.refresh();
        });
      }}
    >
      <fieldset className="grid min-w-0 gap-4" disabled={pending}>
        {children}
        <Button className="justify-self-start" variant={variant} pending={pending} pendingLabel="İşleniyor">
          {label}
        </Button>
      </fieldset>
      {message && <Notice tone={message.ok ? 'success' : 'danger'}>{message.text}</Notice>}
    </form>
  );
}
