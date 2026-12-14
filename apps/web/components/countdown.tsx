'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

const pad = (value: number) => String(value).padStart(2, '0');

/** Kalan süre. Sunucunun saatinden başlar; tarayıcı saati yanlış olan kişi de aynı süreyi görür. */
function split(remainingMs: number) {
  const total = Math.max(0, Math.floor(remainingMs / 1000));
  return {
    days: Math.floor(total / 86_400),
    hours: Math.floor((total % 86_400) / 3600),
    minutes: Math.floor((total % 3600) / 60),
    seconds: total % 60,
  };
}

/** Süre dolunca sayfa yenilenir; sunucu henüz yeni aşamayı görmediyse bu kadar aralıkla ve en çok bu kadar kez yeniden denenir. */
const RETRY_AFTER_MS = 5000;
const MAX_REFRESHES = 3;

/**
 * Geri sayım. Süre dolunca sayfa yenilenir (`router.refresh()`): hedef geçilmiştir, sunucu yeni "şimdi" ile
 * sıradaki aşamayı ve aşama durumlarını yeniden hesaplar. Yoksa yalnızca saniye göstergesi güncellenir, hedef ve
 * takvimdeki "şu an" işareti sayfa elle yenilenene kadar eski kalırdı.
 * Çağıran taraf bileşeni `key={target}` ile verir: hedef aynı kaldıkça yenileme sınırları (sayı, aralık) korunur.
 */
export function Countdown({
  label,
  target,
  serverNow,
}: {
  label: string;
  /** Hedef an (ISO). */
  target: string;
  /** Sayfa üretilirken veritabanının saati (ISO). */
  serverNow: string;
}) {
  // Sunucudan gelen anla başlanır: ilk çizim sunucuyla aynıdır (hydration uyumsuzluğu olmaz). Sayfa yenilenip
  // yeni "şimdi" gelince geçen süre sıfırdan sayılır; bileşen yeniden kurulmaz, yenileme sayacı korunur.
  const [tick, setTick] = useState({ base: serverNow, elapsed: 0 });

  useEffect(() => {
    const start = performance.now();
    const timer = setInterval(() => setTick({ base: serverNow, elapsed: performance.now() - start }), 1000);
    return () => clearInterval(timer);
  }, [serverNow]);

  const elapsed = tick.base === serverNow ? tick.elapsed : 0;
  const remaining = new Date(target).getTime() - new Date(serverNow).getTime();
  const initial = split(remaining);
  const left = split(remaining - elapsed);
  // Yuvarlanmamış kalan süreye bakılır: ekranda 00:00:00 görünürken hedefe hâlâ bir saniyeden az kalmış olabilir.
  const done = remaining - elapsed <= 0;

  const router = useRouter();
  const refreshes = useRef({ target, count: 0, lastAt: Number.NEGATIVE_INFINITY });
  useEffect(() => {
    if (!done) return;
    // Başka bir hedefe geçildiyse sayaç sıfırdan sayılır.
    if (refreshes.current.target !== target)
      refreshes.current = { target, count: 0, lastAt: Number.NEGATIVE_INFINITY };
    const state = refreshes.current;
    if (state.count >= MAX_REFRESHES || performance.now() - state.lastAt < RETRY_AFTER_MS) return;
    state.count += 1;
    state.lastAt = performance.now();
    router.refresh();
    // elapsed her saniye değişir: yenileme gelmediyse bu etki saniyede bir yeniden bakar, sınırlar yukarıda.
  }, [done, elapsed, target, router]);

  // Skor sayacı: oyunlardaki gibi sabit genişlikte piksel rakamlar, birimler küçük harfle yanında.
  return (
    <div className="font-pixel">
      <p className="text-sm tracking-wider uppercase opacity-85">{label}</p>
      {done ? (
        <p className="mt-1 text-2xl">Süre doldu</p>
      ) : (
        <>
          {/* Ekran okuyucu her saniyeyi okumasın: sabit bir cümle ve sayaç ayrı verilir. */}
          <p className="sr-only">
            {initial.days} gün {initial.hours} saat kaldı
          </p>
          <p
            aria-hidden="true"
            className="mt-1 flex flex-wrap items-baseline gap-x-3 leading-none tabular-nums"
          >
            <span className="text-5xl sm:text-6xl">
              {pad(left.days)}
              <span className="ml-1 text-xl">G</span>
            </span>
            <span className="text-2xl sm:text-3xl">
              {pad(left.hours)}:{pad(left.minutes)}:{pad(left.seconds)}
            </span>
          </p>
        </>
      )}
    </div>
  );
}
