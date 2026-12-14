'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

/** Hedef an tam yazılır: "29 Aralık 2026 Salı 01:11". Saat her zaman İstanbul saatidir. */
const FULL = new Intl.DateTimeFormat('tr-TR', {
  timeZone: 'Europe/Istanbul',
  dateStyle: 'full',
  timeStyle: 'short',
});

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
  from,
}: {
  label: string;
  /** Hedef an (ISO). */
  target: string;
  /** Sayfa üretilirken veritabanının saati (ISO). */
  serverNow: string;
  /** Verilirse sürenin başladığı an (ISO): sayacın altında ne kadarının geçtiğini gösteren çubuk çizilir. */
  from?: string;
}) {
  // Saniyeler durdurulabilir (WCAG 2.2.2): kendiliğinden değişen gösterge kişinin isteğiyle durur, hedef tarih yazılı kalır.
  const [frozen, setFrozen] = useState<ReturnType<typeof split> | null>(null);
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

  // Skor sayacı kartı: dört kutuda gün, saat, dakika, saniye; altında hedefin tarihi ve saati düz cümleyle.
  // Renkler yazı renginden türer (currentColor): gece göğünde de etkinlik temasında da okunur.
  const shown = frozen ?? left;
  const units = [
    ['gün', shown.days],
    ['saat', shown.hours],
    ['dakika', shown.minutes],
    ['saniye', shown.seconds],
  ] as const;
  const total = from ? new Date(target).getTime() - new Date(from).getTime() : 0;
  const passed = from && total > 0 ? Math.min(1, Math.max(0, 1 - (remaining - elapsed) / total)) : null;
  return (
    <div className="pixel-frame grid gap-4 bg-current/[0.06] p-5 [--frame:currentColor] sm:p-6">
      <p className="font-pixel text-sm tracking-wider uppercase">{label}</p>
      {done ? (
        <p className="font-pixel text-3xl">Süre doldu</p>
      ) : (
        <>
          {/* Ekran okuyucu her saniyeyi okumasın: sabit bir cümle ve sayaç ayrı verilir. */}
          <p className="sr-only">
            {initial.days} gün {initial.hours} saat kaldı
          </p>
          <ol aria-hidden="true" className="grid grid-cols-4 gap-2 sm:gap-3">
            {units.map(([unit, value]) => (
              <li key={unit} className="grid justify-items-center gap-1 bg-current/10 px-1 pt-3 pb-2">
                <span className="font-pixel text-3xl leading-none tabular-nums sm:text-4xl">
                  {unit === 'gün' ? value : pad(value)}
                </span>
                <span className="text-xs opacity-80">{unit}</span>
              </li>
            ))}
          </ol>
        </>
      )}
      {passed !== null && !done && (
        <div className="grid gap-1.5">
          <div aria-hidden="true" className="grid h-3 grid-cols-20 gap-0.5">
            {Array.from({ length: 20 }, (_, index) => (
              <span
                key={index}
                className={index < Math.round(passed * 20) ? 'bg-current' : 'bg-current/15'}
              />
            ))}
          </div>
          <p className="text-sm opacity-85">Sürenin %{Math.round(passed * 100)} kadarı geçti.</p>
        </div>
      )}
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-sm">
        <p>
          Son an:{' '}
          <time dateTime={target} className="font-semibold">
            {FULL.format(new Date(target))}
          </time>
        </p>
        {!done && (
          <button
            type="button"
            onClick={() => setFrozen((value) => (value ? null : left))}
            aria-pressed={frozen !== null}
            className="min-h-11 underline decoration-1 underline-offset-4 hover:decoration-2"
          >
            {frozen ? 'Sayacı sürdür' : 'Sayacı durdur'}
          </button>
        )}
      </div>
    </div>
  );
}
