'use client';

import { type ReactNode, useId, useRef, useState } from 'react';
import type { ApiResult } from '@/lib/api';
import { Button, Notice } from './ui';

interface ConfirmButtonProps {
  /** Sayfadaki düğmenin yazısı. */
  label: string;
  title: string;
  /** Ne olacağını ve geri alınıp alınamayacağını söyleyen metin. */
  children: ReactNode;
  confirmLabel: string;
  pendingLabel?: string;
  tone?: 'primary' | 'danger';
  /** Onaylanınca çalışır. Hata dönerse pencere açık kalır ve hatayı gösterir. */
  onConfirm: () => Promise<ApiResult<unknown>>;
  onDone?: () => void;
  disabled?: boolean;
}

/**
 * Kritik işlem onayı (yönerge §25). Tarayıcının confirm() kutusu yerine erişilebilir <dialog>:
 * odak pencerede kalır, Esc kapatır, kapanınca odak düğmeye döner.
 */
export function ConfirmButton({
  label,
  title,
  children,
  confirmLabel,
  pendingLabel,
  tone = 'primary',
  onConfirm,
  onDone,
  disabled,
}: ConfirmButtonProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();

  async function confirm() {
    setPending(true);
    setError(undefined);
    let succeeded = false;
    try {
      const result = await onConfirm(); // api() en geç 30 sn'de döner: pencere takılı kalmaz.
      if (result.ok) succeeded = true;
      else setError(result.error.message);
    } catch {
      setError('Bir şeyler ters gitti. Biraz sonra yeniden dene.');
    } finally {
      setPending(false);
    }
    if (!succeeded) return;
    dialog.current?.close();
    onDone?.(); // Buradaki bir hata istek hatası gibi gösterilmez, olduğu gibi yukarı çıkar.
  }

  return (
    <>
      <Button
        type="button"
        variant={tone === 'danger' ? 'quiet' : 'primary'}
        disabled={disabled}
        onClick={() => {
          setError(undefined);
          dialog.current?.showModal();
        }}
      >
        {label}
      </Button>
      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        // İstek sürerken Esc pencereyi kapatmaz: sonuç (hata dahil) görünür kalır.
        onCancel={(event) => {
          if (pending) event.preventDefault();
        }}
        className="m-auto w-[min(32rem,calc(100vw-2rem))] rounded-control bg-surface p-6 text-ink backdrop:bg-night-deep/75"
      >
        <h2 id={titleId} className="text-xl font-bold">
          {title}
        </h2>
        <div className="mt-3 grid gap-3">{children}</div>
        {error && (
          <div className="mt-4">
            <Notice tone="danger">{error}</Notice>
          </div>
        )}
        <div className="mt-6 flex flex-wrap justify-end gap-3">
          <Button type="button" variant="quiet" onClick={() => dialog.current?.close()} disabled={pending}>
            Vazgeç
          </Button>
          <Button
            type="button"
            variant={tone}
            pending={pending}
            pendingLabel={pendingLabel}
            onClick={confirm}
          >
            {confirmLabel}
          </Button>
        </div>
      </dialog>
    </>
  );
}
