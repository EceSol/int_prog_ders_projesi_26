'use client';

import QRCode from 'qrcode';
import { useEffect, useState } from 'react';
import { Notice } from '@/components/ui';
import { api } from '@/lib/api';
import type { QrView } from '@/lib/training-types';

/** Geçici (ağ, zaman aşımı, sunucu) hatalarda ekran kapanmaz, kısa süre sonra yeniden dener. */
const RETRY_CODES = new Set(['NETWORK', 'TIMEOUT', 'INTERNAL']);
const RETRY_MS = 4000;

interface Shown {
  image: string;
  rotatesAt: number;
  rotationSeconds: number;
}

/**
 * Büyük ekran için QR. Kod her `rotationSeconds` saniyede bir değişir; yenisi, sunucunun söylediği anda istenir
 * (bu bilgisayarın saati değil sunucu saati esas alınır). Jeton adresin # kısmındadır, sunucu günlüklerine girmez.
 */
export function QrScreen({ eventId, sessionId }: { eventId: string; sessionId: string }) {
  const [shown, setShown] = useState<Shown>();
  const [problem, setProblem] = useState<{ closed: boolean; message: string }>();
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [skew, setSkew] = useState(0); // sunucu saati − bu bilgisayarın saati (ms)

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    async function load() {
      const result = await api<QrView>(`/events/${eventId}/attendance/sessions/${sessionId}/qr`);
      if (cancelled) return;
      if (!result.ok) {
        setProblem({ closed: result.error.code === 'INVALID_STATE', message: result.error.message });
        if (RETRY_CODES.has(result.error.code)) timer = setTimeout(() => void load(), RETRY_MS);
        return;
      }
      const view = result.data;
      let image: string;
      try {
        image = await QRCode.toDataURL(view.url, { width: 560, margin: 2, errorCorrectionLevel: 'M' });
      } catch {
        setProblem({ closed: false, message: 'QR kodu çizilemedi. Sayfayı yenile.' });
        return;
      }
      if (cancelled) return;
      const offset = new Date(view.now).getTime() - Date.now();
      const rotatesAt = new Date(view.rotatesAt).getTime();
      setSkew(offset);
      setProblem(undefined);
      setShown({ image, rotatesAt, rotationSeconds: view.rotationSeconds });
      setSecondsLeft(Math.max(0, Math.ceil((rotatesAt - (Date.now() + offset)) / 1000)));
      // Pencere sınırından biraz sonra iste: sunucu yeni pencerenin kodunu verir.
      timer = setTimeout(() => void load(), Math.max(rotatesAt - (Date.now() + offset) + 250, 500));
    }

    void load();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [eventId, sessionId]);

  useEffect(() => {
    if (!shown) return;
    const tick = setInterval(
      () => setSecondsLeft(Math.max(0, Math.ceil((shown.rotatesAt - (Date.now() + skew)) / 1000))),
      1000,
    );
    return () => clearInterval(tick);
  }, [shown, skew]);

  return (
    <div className="grid justify-items-center gap-5">
      {problem && (
        <div className="w-full max-w-lg">
          <Notice tone="danger">
            {problem.closed
              ? 'Yoklama kapalı. Oturum sayfasından “QR’ı aç” de, sonra bu sayfayı yenile.'
              : problem.message}
          </Notice>
        </div>
      )}
      {shown && !problem?.closed ? (
        <>
          {/* Beyaz zemin: koyu temada da kod okunabilir kalır. */}
          <div className="w-full max-w-lg rounded-control bg-white p-3">
            <img src={shown.image} alt="Yoklama için QR kodu" className="aspect-square h-auto w-full" />
          </div>
          <p className="text-center text-lg font-semibold">Telefonunun kamerasıyla okut</p>
          <p className="text-center text-ink-soft">
            Giriş yapmış olman gerekir. Kod her {shown.rotationSeconds} saniyede bir değişir; fotoğrafı
            çekilen kod işe yaramaz.
          </p>
          <p className="text-ink-soft" aria-hidden="true">
            Yeni koda {secondsLeft} sn
          </p>
        </>
      ) : (
        !problem && <p className="text-ink-soft">QR kodu hazırlanıyor…</p>
      )}
    </div>
  );
}
