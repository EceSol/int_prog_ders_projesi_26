'use client';

import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { CACTUS, DINO_BODY, DINO_LEGS_A, DINO_LEGS_B, Icon } from './sprites';

/**
 * Ana sayfadaki koşu oynanabilir: internet yokken açılan dinozor oyunu gibi. Boşluk, ↑ ya da dokunma zıplatır,
 * kaktüsler sağdan gelir, hız giderek artar. En iyi skor bu tarayıcıda saklanır (localStorage), sunucuya gitmez.
 *
 * Oyun durmuşken takvim şeridi (children) olduğu gibi görünür. Oyun başlayınca şeridin çizimleri gizlenir, aynı yerde
 * bir tuval (canvas) açılır; aşama adları ve tarihler altta kalır. Oyun yalnızca kişi başlatınca başlar: hareket azaltma
 * tercihi olan biri sayfada kendiliğinden kıpırdayan bir şey görmez.
 */

type Phase = 'idle' | 'playing' | 'over';

const COLORS = { body: '#eef3f7', spine: '#2db6bc', eye: '#0b0f2a', cactus: '#f28f25', cactusFar: '#a9b9c3' };
const BEST_KEY = 'gamejam.dino.best';
/** Yerçekimi ve zıplama yüksekliği (birim = çizim pikselinin üçte biri): tuvalin üst sınırına çarpmadan kaktüsü aşar. */
const GRAVITY = 3000;
const JUMP_HEIGHT = 58;

interface Obstacle {
  x: number;
  scale: number;
  count: number;
  color: string;
}

interface World {
  width: number;
  height: number;
  /** Bir çizim pikselinin ekrandaki boyu (CSS piksel). */
  p: number;
  dinoX: number;
  y: number;
  vy: number;
  speed: number;
  distance: number;
  nextGap: number;
  obstacles: Obstacle[];
  legTimer: number;
}

const pad = (value: number) => String(Math.floor(value)).padStart(5, '0');

function readBest() {
  try {
    return Number(window.localStorage.getItem(BEST_KEY)) || 0;
  } catch {
    return 0;
  }
}

function drawGrid(
  ctx: CanvasRenderingContext2D,
  rows: readonly string[],
  paint: Record<string, string>,
  x: number,
  y: number,
  p: number,
) {
  rows.forEach((row, rowIndex) => {
    for (let col = 0; col < row.length; col += 1) {
      const color = paint[row[col] as string];
      if (!color) continue;
      ctx.fillStyle = color;
      // Kenarlar tam piksele yuvarlanır: kareler arasında ince boşluk kalmaz.
      const left = Math.round(x + col * p);
      const top = Math.round(y + rowIndex * p);
      ctx.fillRect(left, top, Math.round(x + (col + 1) * p) - left, Math.round(y + (rowIndex + 1) * p) - top);
    }
  });
}

export function DinoGame({
  children,
  dinoColumn,
  columns,
}: {
  children: ReactNode;
  /** Dinozorun durduğu sütun (şimdiki aşama); oyunda dinozor aynı yerden koşar. */
  dinoColumn: number;
  columns: number;
}) {
  const [phase, setPhase] = useState<Phase>('idle');
  const [result, setResult] = useState<{ score: number; best: number; record: boolean } | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const bandRef = useRef<HTMLDivElement>(null);
  const scoreRef = useRef<HTMLSpanElement>(null);
  const bestRef = useRef<HTMLSpanElement>(null);
  const world = useRef<World | null>(null);
  const frame = useRef(0);
  const phaseRef = useRef<Phase>('idle');
  const visible = useRef(false);

  const setPhaseBoth = useCallback((next: Phase) => {
    phaseRef.current = next;
    setPhase(next);
  }, []);

  // En iyi skor ilk boyamadan sonra okunur: sunucu ile tarayıcının çizdiği metin aynı kalır.
  useEffect(() => {
    if (bestRef.current) bestRef.current.textContent = pad(readBest());
  }, []);

  const measure = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.round(rect.width * ratio);
    canvas.height = Math.round(rect.height * ratio);
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.imageSmoothingEnabled = false;
    return { ctx, width: rect.width, height: rect.height };
  }, []);

  const loop = useCallback(() => {
    let last = performance.now();
    const tick = (now: number) => {
      const w = world.current;
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      if (!w || !ctx) return;
      const dt = Math.min((now - last) / 1000, 1 / 30);
      last = now;
      const unit = w.p / 3;
      const ground = w.height - 2;
      const dinoH = 18 * w.p;

      // Fizik: yerçekimi, zıplama, dünya sola kayar.
      w.vy += GRAVITY * unit * dt;
      w.y = Math.min(0, w.y + w.vy * dt);
      if (w.y === 0) w.vy = 0;
      w.speed = Math.min(720 * unit, w.speed + 14 * unit * dt);
      const step = w.speed * dt;
      w.distance += step;
      w.legTimer += dt;
      w.obstacles.forEach((obstacle) => {
        obstacle.x -= step;
      });
      w.obstacles = w.obstacles.filter((obstacle) => obstacle.x > -40 * w.p);

      // Yeni engel: aradaki boşluk hıza göre ayarlanır, her engel zıplanarak geçilebilir.
      const lastObstacle = w.obstacles[w.obstacles.length - 1];
      if (!lastObstacle || w.width - lastObstacle.x > w.nextGap) {
        const count = Math.random() < 0.25 ? 2 : 1;
        const scale = Math.random() < 0.35 ? 0.75 : 1;
        w.obstacles.push({
          x: w.width + 4,
          scale,
          count,
          color: Math.random() < 0.7 ? COLORS.cactus : COLORS.cactusFar,
        });
        const airtime = (2 * Math.sqrt(2 * GRAVITY * JUMP_HEIGHT * unit * unit)) / (GRAVITY * unit);
        w.nextGap = w.speed * airtime * (1.25 + Math.random() * 1.4) + 30 * w.p;
      }

      // Çarpışma: kutular kenarlardan biraz içeri alınır, sıyırıp geçmek oyunu bitirmez.
      const dinoBox = { left: w.dinoX + 3 * w.p, right: w.dinoX + 15 * w.p, bottom: ground + w.y - w.p };
      const hit = w.obstacles.some((obstacle) => {
        const cw = 9 * w.p * obstacle.scale * obstacle.count;
        const ch = 12 * w.p * obstacle.scale;
        return (
          obstacle.x + w.p < dinoBox.right &&
          obstacle.x + cw - w.p > dinoBox.left &&
          dinoBox.bottom > ground - ch + w.p
        );
      });

      const score = w.distance / (8 * w.p);
      if (scoreRef.current) scoreRef.current.textContent = pad(score);

      // Çizim
      ctx.clearRect(0, 0, w.width, w.height);
      w.obstacles.forEach((obstacle) => {
        const p = w.p * obstacle.scale;
        for (let i = 0; i < obstacle.count; i += 1) {
          drawGrid(ctx, CACTUS, { '#': obstacle.color }, obstacle.x + i * 8 * p, ground - 12 * p, p);
        }
      });
      const top = ground - dinoH + w.y;
      const paint = { '#': COLORS.body, s: COLORS.spine, o: COLORS.eye };
      drawGrid(ctx, DINO_BODY, paint, w.dinoX, top, w.p);
      const airborne = w.y < 0;
      const legs = airborne || Math.floor(w.legTimer / 0.1) % 2 === 0 ? DINO_LEGS_A : DINO_LEGS_B;
      drawGrid(ctx, legs, paint, w.dinoX, top + 14 * w.p, w.p);

      if (hit) {
        const best = Math.max(readBest(), Math.floor(score));
        const record = Math.floor(score) >= best && Math.floor(score) > 0;
        try {
          window.localStorage.setItem(BEST_KEY, String(best));
        } catch {
          // Gizli sekmede depolama kapalı olabilir; skor yalnızca bu oyunda kalır.
        }
        if (bestRef.current) bestRef.current.textContent = pad(best);
        setResult({ score: Math.floor(score), best, record });
        setPhaseBoth('over');
        return;
      }
      frame.current = requestAnimationFrame(tick);
    };
    frame.current = requestAnimationFrame(tick);
  }, [setPhaseBoth]);

  const start = useCallback(() => {
    // Tuval ancak oyun başlarken görünür olur; ölçü bir sonraki karede alınır.
    setResult(null);
    setPhaseBoth('playing');
    requestAnimationFrame(() => {
      const size = measure();
      if (!size) return;
      // Çizim pikseli, durgun şeritteki dinozorla aynı boyda: zemin satırının ~%78'i, 18 piksel boy.
      const rowHeight = bandRef.current?.querySelector('li > div')?.getBoundingClientRect().height ?? 72;
      const p = (rowHeight * 0.78) / 18;
      world.current = {
        width: size.width,
        height: size.height,
        p,
        dinoX: (dinoColumn / Math.max(columns, 1)) * size.width,
        y: 0,
        vy: 0,
        speed: 340 * (p / 3),
        distance: 0,
        nextGap: size.width * 0.45,
        obstacles: [],
        legTimer: 0,
      };
      cancelAnimationFrame(frame.current);
      // Odak oyun alanına geçer: düğmede kalsaydı Boşluk düğmeye basardı ("Bitir"), zıplamazdı.
      bandRef.current?.focus({ preventScroll: true });
      loop();
    });
  }, [columns, dinoColumn, loop, measure, setPhaseBoth]);

  const jump = useCallback(() => {
    const w = world.current;
    if (!w || phaseRef.current !== 'playing' || w.y < 0) return;
    const unit = w.p / 3;
    w.vy = -Math.sqrt(2 * GRAVITY * JUMP_HEIGHT * unit * unit);
  }, []);

  const stop = useCallback(() => {
    cancelAnimationFrame(frame.current);
    world.current = null;
    setResult(null);
    setPhaseBoth('idle');
  }, [setPhaseBoth]);

  const act = useCallback(() => {
    if (phaseRef.current === 'playing') jump();
    else start();
  }, [jump, start]);

  // Klavye: odak bir düğme ya da form alanındaysa dokunulmaz (Boşluk orada kendi işini yapar).
  // Şerit ekrandayken Boşluk/↑ oyunu başlatır ve zıplatır; ekranda değilken sayfa her zamanki gibi kayar.
  useEffect(() => {
    const band = bandRef.current;
    const observer = new IntersectionObserver(([entry]) => {
      visible.current = Boolean(entry?.isIntersecting);
    });
    if (band) observer.observe(band);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && phaseRef.current !== 'idle') {
        stop();
        return;
      }
      if (event.key !== ' ' && event.key !== 'ArrowUp') return;
      const active = document.activeElement;
      const onPage = !active || active === document.body || active === bandRef.current;
      if (!onPage || event.altKey || event.ctrlKey || event.metaKey) return;
      if (phaseRef.current !== 'playing' && !visible.current) return;
      event.preventDefault();
      act();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      observer.disconnect();
      window.removeEventListener('keydown', onKey);
      cancelAnimationFrame(frame.current);
    };
  }, [act, stop]);

  const playing = phase !== 'idle';

  return (
    <div className="group/game" data-playing={playing}>
      <div className="mb-16 flex flex-wrap items-center justify-between gap-x-6 gap-y-3 font-pixel">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          {phase === 'playing' ? (
            <button
              key="bitir"
              type="button"
              onClick={stop}
              className="pixel-frame inline-flex min-h-11 items-center gap-2 px-4 tracking-wide text-snow [--frame:var(--mist)] hover:text-turquoise hover:[--frame:var(--turquoise)]"
            >
              <Icon name="stop" />
              Bitir
            </button>
          ) : (
            <button
              key="oyna"
              type="button"
              onClick={start}
              className="pixel-frame inline-flex min-h-11 items-center gap-2 px-4 tracking-wide text-snow [--frame:var(--turquoise)] hover:text-turquoise"
            >
              <Icon name={phase === 'over' ? 'retry' : 'arrow'} />
              {phase === 'over' ? 'Tekrar oyna' : 'Dinozorla oyna'}
            </button>
          )}
          <span className="font-sans text-sm text-mist">
            {phase === 'over' && result
              ? result.record
                ? `Yeni rekor: ${result.score}!`
                : `Çarptın! Skor ${result.score}`
              : 'Zıpla: Boşluk, ↑ ya da dokun · Çık: Esc'}
          </span>
        </div>
        <p aria-hidden="true" className="flex gap-5 text-base tracking-widest text-mist tabular-nums">
          <span>
            EN İYİ <span ref={bestRef}>00000</span>
          </span>
          <span className="text-snow">
            SKOR <span ref={scoreRef}>00000</span>
          </span>
        </p>
        <p className="sr-only" aria-live="polite">
          {phase === 'over' && result
            ? `Oyun bitti. Skorun ${result.score}, en iyi skorun ${result.best}.`
            : ''}
        </p>
      </div>
      {/* Dokunma: şeridin üstüne dokunmak zıplatır. Tuval tıklamayı almaz, düğmeler çalışır. */}
      <div
        ref={bandRef}
        tabIndex={-1}
        role="group"
        aria-label="Dinozor oyunu"
        onPointerDown={(event) => {
          if (event.pointerType === 'mouse' && event.button !== 0) return;
          event.preventDefault();
          act();
        }}
        className="relative cursor-pointer touch-manipulation outline-none select-none"
      >
        {children}
        <canvas
          ref={canvasRef}
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 -top-16 hidden h-[8.5rem] w-full group-data-[playing=true]/game:block sm:h-[9.5rem]"
        />
      </div>
    </div>
  );
}
