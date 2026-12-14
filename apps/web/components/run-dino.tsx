'use client';

import { useState } from 'react';
import { Dino } from './sprites';

/**
 * Şimdiki aşamada duran dinozor. Sayfa açılınca soldan koşarak gelir; tıklanınca (ya da odaktayken Boşluk/Enter) zıplar.
 * Hareket azaltma tercihinde yerinde durur: animasyon sınıfları o tercihte hiçbir şey yapmaz.
 */
export function RunDino({ className = '' }: { className?: string }) {
  const [jumps, setJumps] = useState(0);
  return (
    <span className={`dino-arrive inline-block ${className}`}>
      <button
        type="button"
        onClick={() => setJumps((count) => count + 1)}
        aria-label="Dinozoru zıplat"
        className="block outline-offset-2"
      >
        {/* Her tıklama yeni bir öğe: animasyon baştan başlar. */}
        <span key={jumps} className={`block ${jumps > 0 ? 'dino-jump' : ''}`}>
          <Dino running className="block h-14 w-auto sm:h-[4.5rem]" />
        </span>
      </button>
    </span>
  );
}
