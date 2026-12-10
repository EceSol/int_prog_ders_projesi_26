import { describeStages, type StageProgress, type StageWindow } from '@/lib/stages';
import { formatRange } from '@/lib/time';

const PROGRESS_LABELS: Record<StageProgress, string> = {
  done: 'Bitti',
  current: 'Şu an',
  upcoming: 'Sırada',
};

/**
 * Aşamaların dikey zaman çizelgesi. Durum yalnızca renkle değil yazıyla da söylenir.
 * `now` API'nin saatidir: tarayıcı saati yanlış olan kişi de aynı aşamayı görür.
 */
export function StageTimeline({ stages, now }: { stages: readonly StageWindow[]; now: string }) {
  const rows = describeStages(stages, now);
  return (
    <ol aria-label="Etkinlik aşamaları" className="grid gap-0 border-y border-line">
      {rows.map((row) => (
        <li
          key={row.stage}
          aria-current={row.progress === 'current' ? 'step' : undefined}
          className={`grid gap-1 border-b border-line px-1 py-3 last:border-b-0 sm:grid-cols-[9rem_1fr_auto] sm:items-baseline sm:gap-x-4 ${
            row.progress === 'current' ? 'bg-success-ground' : ''
          }`}
        >
          <span className="font-semibold">{row.label}</span>
          <span className={row.progress === 'done' ? 'text-ink-soft' : ''}>
            {formatRange(row.startsAt, row.endsAt)}
          </span>
          <span className={`font-semibold ${row.progress === 'done' ? 'text-ink-soft' : ''}`}>
            {PROGRESS_LABELS[row.progress]}
          </span>
        </li>
      ))}
    </ol>
  );
}
