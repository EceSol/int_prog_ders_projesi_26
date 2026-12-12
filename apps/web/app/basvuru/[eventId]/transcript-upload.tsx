'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useId, useRef, useState } from 'react';
import { Button, Notice, textLink } from '@/components/ui';
import { FILE_SCAN_LABELS, formatBytes } from '@/lib/labels';
import type { ApplicationView } from '@/lib/server-api';
import { uploadFile } from '@/lib/upload';

const MAX_BYTES = 10 * 1024 * 1024;
/** Tarama sürerken durum bu aralıkla yenilenir; en fazla MAX_CHECKS kez (≈ 3 dakika), sonra elle yenilenir. */
const CHECK_EVERY_MS = 4000;
const MAX_CHECKS = 45;
const ACCEPT = '.pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg';

/**
 * Transkript yükleme: dosya seçilir, "Yükle" ile ilerleme çubuğuyla gönderilir. Yüklenen dosya güvenlik
 * taramasından geçene kadar "taranıyor" görünür; başvuru taranmadan da gönderilebilir, organizatör taramadan
 * sonra inceler. Form alanlarından bağımsızdır: yazdıkların yüklemeyle kaybolmaz.
 * Tarama sürerken durum birkaç saniyede bir yenilenir (router.refresh yalnızca sunucu verisini tazeler, formdaki
 * yazılanlara dokunmaz): reddedilen dosya, değiştirme süresi işlerken fark edilmeden kalmaz.
 */
export function TranscriptUpload({
  eventId,
  transcript,
  canUpload,
  error,
}: {
  eventId: string;
  transcript: ApplicationView['transcript'];
  canUpload: boolean;
  /** Başvuru gönderilirken bu kutuya ait gelen hata (örn. "Transkriptini yükle"). */
  error?: string;
}) {
  const router = useRouter();
  const inputId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [percent, setPercent] = useState<number>();
  const [message, setMessage] = useState<{ tone: 'danger' | 'success'; text: string }>();
  const pending = percent !== undefined;
  const scanning = transcript?.status === 'quarantined';
  // Vazgeçilen dosyanın kimliği: yeni dosya yüklenince (kimlik değişince) yoklama yeniden başlar.
  const [gaveUpOn, setGaveUpOn] = useState<string>();
  const transcriptId = transcript?.id;
  const gaveUp = scanning && gaveUpOn === transcriptId;

  useEffect(() => {
    if (!scanning || !transcriptId) return;
    let checks = 0;
    const timer = setInterval(() => {
      if (document.visibilityState !== 'visible') return; // arka plandaki sekme boşuna istek atmaz
      if (++checks > MAX_CHECKS) {
        clearInterval(timer);
        setGaveUpOn(transcriptId);
        return;
      }
      router.refresh();
    }, CHECK_EVERY_MS);
    return () => clearInterval(timer);
  }, [scanning, transcriptId, router]);

  async function upload() {
    const file = input.current?.files?.[0];
    if (!file) {
      setMessage({ tone: 'danger', text: 'Önce bir dosya seç.' });
      return;
    }
    if (file.size > MAX_BYTES) {
      setMessage({ tone: 'danger', text: 'Dosya en fazla 10 MB olabilir.' });
      return;
    }
    setMessage(undefined);
    setPercent(0);
    const result = await uploadFile(`/applicant/events/${eventId}/application/transcript`, file, setPercent);
    setPercent(undefined);
    if (!result.ok) {
      setMessage({ tone: 'danger', text: result.error.message });
      return;
    }
    if (input.current) input.current.value = '';
    setMessage({
      tone: 'success',
      text: 'Dosya yüklendi. Güvenlik taramasından geçince organizatör inceleyecek.',
    });
    router.refresh();
  }

  return (
    <div className="grid gap-4">
      {transcript ? (
        <div className="grid gap-1 rounded-control border border-line px-4 py-3">
          <p className="font-semibold wrap-anywhere">{transcript.name}</p>
          <p className="text-ink-soft">
            {formatBytes(transcript.sizeBytes)} · {FILE_SCAN_LABELS[transcript.status] ?? transcript.status}
          </p>
          {scanning && (
            <p className="text-[0.9375rem] text-ink-soft" aria-live="polite">
              {gaveUp
                ? 'Tarama uzun sürüyor. Birazdan durumu yenileyerek kontrol edebilirsin.'
                : 'Durum kendiliğinden güncellenir.'}{' '}
              <button type="button" className={textLink} onClick={() => router.refresh()}>
                Durumu yenile
              </button>
            </p>
          )}
          {transcript.status === 'clean' && (
            <p>
              <a href={`/api/files/${transcript.id}`} className={textLink}>
                Yüklediğim dosyayı indir
              </a>
            </p>
          )}
          {(transcript.status === 'rejected' || transcript.status === 'scan_failed') && (
            <p className="text-danger" role="alert">
              {transcript.status === 'rejected'
                ? 'Bu dosya kullanılamaz. Başka bir dosya yükle.'
                : 'Dosya taranamadı. Tarama kendiliğinden yeniden denenir; durumu yenileyerek bakabilir ya da yeni bir dosya yükleyebilirsin.'}
              {transcript.status === 'scan_failed' && (
                <>
                  {' '}
                  <button type="button" className={textLink} onClick={() => router.refresh()}>
                    Durumu yenile
                  </button>
                </>
              )}
            </p>
          )}
        </div>
      ) : (
        <p className="text-ink-soft">Henüz transkript yüklemedin.</p>
      )}

      {canUpload && (
        <div className="grid gap-2">
          <label htmlFor={inputId} className="font-semibold">
            {transcript ? 'Yeni transkript dosyası' : 'Transkript dosyası'}
          </label>
          <input
            ref={input}
            id={inputId}
            type="file"
            accept={ACCEPT}
            disabled={pending}
            aria-describedby={`${inputId}-ipucu`}
            aria-invalid={error ? true : undefined}
            className="w-full rounded-control border border-field bg-surface px-3.5 py-2.5 text-ink file:mr-4 file:rounded-control file:border-0 file:bg-ground file:px-3 file:py-1.5 file:font-semibold file:text-ink"
          />
          <p id={`${inputId}-ipucu`} className="text-[0.9375rem] text-ink-soft">
            PDF, PNG ya da JPG; en çok 10 MB. Adın, öğrenci numaran ve bölümün okunabilir olmalı.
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
              {transcript ? 'Yeni dosyayı yükle' : 'Yükle'}
            </Button>
          </div>
        </div>
      )}

      {error && !message && (
        <p role="alert" className="text-[0.9375rem] font-medium text-danger">
          {error}
        </p>
      )}
      {message && <Notice tone={message.tone}>{message.text}</Notice>}
    </div>
  );
}
