'use client';

import { useRouter } from 'next/navigation';
import { type ReactNode, useState } from 'react';
import type { z } from 'zod';
import type { ApiResult } from '@/lib/api';
import { useApiForm } from '@/lib/use-api-form';
import { Button, Notice } from './ui';

interface SaveFormProps<Schema extends z.ZodType> {
  /** API'nin kullandığı şema: tarayıcıdaki kontrol yalnızca kolaylıktır, geçerli olan API'nin kontrolüdür. */
  schema: Schema;
  send: (input: z.output<Schema>) => Promise<ApiResult<unknown>>;
  /** Formda görünmeyen değerler (örn. değişmeden korunan dosya kimlikleri). */
  extra?: Record<string, unknown>;
  /** Alan kutuları; hata metinleri alan adına göre gelir. */
  children: (fields: Record<string, string>) => ReactNode;
  submitLabel?: string;
  submitDisabled?: boolean;
  pendingLabel?: string;
  savedMessage?: string;
  /** Arşivlenmiş etkinlik: kutular kilitli, düğme yok. */
  readOnly?: boolean;
  /**
   * Bu değer değişince kutular kaydedilmiş değerlerle yeniden kurulur (sunucunun düzelttiği değerler görünür,
   * gerekçe gibi tek kullanımlık kutular boşalır). Başarı bildirimi bundan etkilenmez.
   */
  resetKey?: string;
  /** Kaydet düğmesinin yanındaki ek düğmeler (örn. Vazgeç). */
  actions?: ReactNode;
  /** Başarılı kayıttan sonra çalışır (örn. düzenleme kutusunu kapatmak için). */
  onSaved?: () => void;
}

/**
 * Kaydet düğmeli ayar formu: şemayla doğrular, gönderir, başarıda sayfayı tazeler ve "Kaydedildi" der.
 * Kutuya yeniden yazılınca bildirim kalkar.
 */
export function SaveForm<Schema extends z.ZodType>({
  schema,
  send,
  extra,
  children,
  submitLabel = 'Kaydet',
  submitDisabled = false,
  pendingLabel = 'Kaydediliyor',
  savedMessage = 'Kaydedildi.',
  readOnly = false,
  resetKey,
  actions,
  onSaved,
}: SaveFormProps<Schema>) {
  const router = useRouter();
  const [saved, setSaved] = useState(false);
  const { onSubmit, pending, error, fields } = useApiForm({
    schema,
    extra,
    send,
    onSuccess: () => {
      setSaved(true);
      router.refresh();
      onSaved?.();
    },
  });

  return (
    // method="post": betik yüklenmeden gönderilirse bilgiler adres çubuğuna yazılmaz.
    <form
      onSubmit={(event) => {
        if (submitDisabled) {
          event.preventDefault();
          return;
        }
        setSaved(false);
        return onSubmit(event);
      }}
      onChange={() => setSaved(false)}
      method="post"
      noValidate
      className="grid gap-5"
    >
      <fieldset disabled={readOnly} className="grid min-w-0 gap-5">
        <div key={resetKey} className="grid min-w-0 gap-5">
          {children(fields)}
        </div>
      </fieldset>
      {error && <Notice tone="danger">{error.message}</Notice>}
      {!readOnly && (
        <div className="flex flex-wrap items-center gap-4">
          <Button type="submit" disabled={submitDisabled} pending={pending} pendingLabel={pendingLabel}>
            {submitLabel}
          </Button>
          {actions}
          {saved && <Notice tone="success">{savedMessage}</Notice>}
        </div>
      )}
    </form>
  );
}
