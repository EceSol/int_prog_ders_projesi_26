'use client';

import { useEffect, useState } from 'react';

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
  // Sunucudan gelen anla başlanır: ilk çizim sunucuyla aynıdır (hydration uyumsuzluğu olmaz).
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    const start = performance.now();
    const timer = setInterval(() => setElapsed(performance.now() - start), 1000);
    return () => clearInterval(timer);
  }, []);

  const initial = split(new Date(target).getTime() - new Date(serverNow).getTime());
  const left = split(new Date(target).getTime() - new Date(serverNow).getTime() - elapsed);
  const done = left.days + left.hours + left.minutes + left.seconds === 0;

  return (
    <div>
      <p className="text-lg font-semibold">{label}</p>
      {done ? (
        <p className="mt-1 text-2xl font-bold">Süre doldu</p>
      ) : (
        <>
          {/* Ekran okuyucu her saniyeyi okumasın: sabit bir cümle ve sayaç ayrı verilir. */}
          <p className="sr-only">
            {initial.days} gün {initial.hours} saat kaldı
          </p>
          <p aria-hidden="true" className="mt-1 flex flex-wrap items-baseline gap-x-5 gap-y-1 tabular-nums">
            <span className="text-4xl font-bold sm:text-5xl">
              {left.days}
              <span className="ml-1.5 text-lg font-semibold">gün</span>
            </span>
            <span className="text-2xl font-semibold">
              {pad(left.hours)}:{pad(left.minutes)}:{pad(left.seconds)}
            </span>
          </p>
        </>
      )}
    </div>
  );
}
