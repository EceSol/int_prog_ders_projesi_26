'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useId, useRef, useState } from 'react';
import { ConfirmButton } from '@/components/confirm-button';
import { Button, EmptyState, Notice } from '@/components/ui';
import { api } from '@/lib/api';
import { FILE_SCAN_LABELS } from '@/lib/labels';
import type { GameView } from '@/lib/server-api';
import { uploadFile } from '@/lib/upload';

const MAX_BYTES = 5 * 1024 * 1024;
const ACCEPT = '.png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp';
/** Tarama sürerken durum bu aralıkla yenilenir; en fazla MAX_CHECKS kez, sonra elle yenilenir. */
const CHECK_EVERY_MS = 4000;
const MAX_CHECKS = 45;

/**
 * Ekran görüntüleri: yüklenen görsel güvenlik taramasından geçene kadar "taranıyor" görünür; temiz çıkınca
 * küçük resmi gösterilir. İlk görsel oyunun kapağıdır. Kaldırmak yalnızca oyundan ayırır.
 */
export function Screenshots({
  eventId,
  screenshots,
  max,
  canEdit,
}: {
  eventId: string;
  screenshots: GameView['screenshots'];
  max: number;
  canEdit: boolean;
}) {
  const router = useRouter();
  const inputId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [percent, setPercent] = useState<number>();
  const [message, setMessage] = useState<{ tone: 'danger' | 'success'; text: string }>();
  const pending = percent !== undefined;
  const scanning = screenshots.some((shot) => shot.status === 'quarantined');

  useEffect(() => {
    if (!scanning) return;
    let checks = 0;
    const timer = setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      if (++checks > MAX_CHECKS) {
        clearInterval(timer);
        return;
      }
      router.refresh();
    }, CHECK_EVERY_MS);
    return () => clearInterval(timer);
  }, [scanning, router]);

  async function upload() {
    const file = input.current?.files?.[0];
    if (!file) {
      setMessage({ tone: 'danger', text: 'Önce bir görsel seç.' });
      return;
    }
    if (file.size > MAX_BYTES) {
      setMessage({ tone: 'danger', text: 'Görsel en fazla 5 MB olabilir.' });
      return;
    }
    setMessage(undefined);
    setPercent(0);
    const result = await uploadFile(`/events/${eventId}/game/screenshots`, file, setPercent);
    setPercent(undefined);
    if (!result.ok) {
      setMessage({ tone: 'danger', text: result.error.message });
      return;
    }
    if (input.current) input.current.value = '';
    setMessage({ tone: 'success', text: 'Görsel yüklendi. Güvenlik taramasından geçince görünür olur.' });
    router.refresh();
  }

  return (
    <div className="grid gap-5">
      {screenshots.length === 0 ? (
        <EmptyState title="Henüz ekran görüntüsü yok">
          Oyunundan birkaç görsel ekle; ilki oyunun kapağı olur.
        </EmptyState>
      ) : (
        <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {screenshots.map((shot, index) => (
            <li key={shot.fileId} className="grid content-start gap-2 rounded-control border border-line p-3">
              {shot.status === 'clean' ? (
                <img
                  src={`/api/public/files/${shot.fileId}`}
                  alt={`Ekran görüntüsü ${index + 1}`}
                  className="aspect-video w-full rounded-control bg-ground object-contain"
                />
              ) : (
                <p className="flex aspect-video items-center justify-center rounded-control bg-ground px-3 text-center text-ink-soft">
                  {FILE_SCAN_LABELS[shot.status] ?? shot.status}
                </p>
              )}
              <p className="text-[0.9375rem] text-ink-soft">
                {index === 0 ? 'Kapak görseli' : `Görsel ${index + 1}`}
              </p>
              {canEdit && (
                <div>
                  <ConfirmButton
                    label="Kaldır"
                    tone="danger"
                    title="Görsel oyundan kaldırılsın mı?"
                    confirmLabel="Kaldır"
                    pendingLabel="Kaldırılıyor"
                    onConfirm={() =>
                      api(`/events/${eventId}/game/screenshots/${shot.fileId}`, { method: 'DELETE' })
                    }
                    onDone={() => router.refresh()}
                  >
                    <p>Görsel oyunun sayfasından çıkar. Dilersen sonra yeniden yükleyebilirsin.</p>
                  </ConfirmButton>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {canEdit && screenshots.length < max && (
        <div className="grid max-w-xl gap-2">
          <label htmlFor={inputId} className="font-semibold">
            Yeni ekran görüntüsü
          </label>
          <input
            ref={input}
            id={inputId}
            type="file"
            accept={ACCEPT}
            disabled={pending}
            aria-describedby={`${inputId}-ipucu`}
            className="w-full rounded-control border border-field bg-surface px-3.5 py-2.5 text-ink file:mr-4 file:rounded-control file:border-0 file:bg-ground file:px-3 file:py-1.5 file:font-semibold file:text-ink"
          />
          <p id={`${inputId}-ipucu`} className="text-[0.9375rem] text-ink-soft">
            PNG, JPG ya da WebP; en çok 5 MB. En fazla {max} görsel eklenebilir ({screenshots.length}/{max}).
          </p>
          {pending && (
            <div className="grid gap-1">
              <progress value={percent} max={100} aria-label="Yükleme ilerlemesi" className="w-full" />
              <p className="text-[0.9375rem] text-ink-soft" aria-live="polite">
                %{percent} yüklendi
              </p>
            </div>
          )}
          <div>
            <Button
              type="button"
              variant="quiet"
              onClick={upload}
              pending={pending}
              pendingLabel="Yükleniyor"
            >
              Görseli yükle
            </Button>
          </div>
        </div>
      )}
      {canEdit && screenshots.length >= max && (
        <p className="text-ink-soft">En fazla {max} görsel eklenebilir; yenisi için önce birini kaldır.</p>
      )}
      {message && <Notice tone={message.tone}>{message.text}</Notice>}
    </div>
  );
}
