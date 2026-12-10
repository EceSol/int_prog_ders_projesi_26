import { EVENT_STAGE_LABELS, EVENT_STAGES, type EventStage } from '@gamejam/shared';

export interface StageWindow {
  stage: EventStage;
  startsAt: string;
  endsAt: string;
}

export type StageProgress = 'done' | 'current' | 'upcoming';

export interface StageRow extends StageWindow {
  label: string;
  progress: StageProgress;
}

/** Aşamaları sıraya dizer ve her birinin şu an nerede olduğunu söyler. `now` API'nin (veritabanının) saatidir. */
export function describeStages(stages: readonly StageWindow[], now: string): StageRow[] {
  const at = new Date(now).getTime();
  return EVENT_STAGES.flatMap((stage) => {
    const window = stages.find((item) => item.stage === stage);
    if (!window) return [];
    const progress: StageProgress =
      at >= new Date(window.endsAt).getTime()
        ? 'done'
        : at >= new Date(window.startsAt).getTime()
          ? 'current'
          : 'upcoming';
    return [{ ...window, label: EVENT_STAGE_LABELS[stage], progress }];
  });
}

export interface Milestone {
  /** "Başvurunun kapanmasına" gibi, geri sayımın neye doğru aktığını söyler. */
  label: string;
  at: string;
}

const OPENS: Record<EventStage, string> = {
  application: 'Başvurunun açılmasına',
  training: 'Eğitimin başlamasına',
  jam: 'Game Jam’in başlamasına',
  results: 'Sonuçların açıklanmasına',
};

/**
 * Geri sayımın hedefi: başvuru sürüyorsa kapanışı, değilse sıradaki aşamanın başlangıcı.
 * Bütün aşamalar bittiyse hedef yoktur.
 */
export function nextMilestone(stages: readonly StageWindow[], now: string): Milestone | null {
  const rows = describeStages(stages, now);
  const application = rows.find((row) => row.stage === 'application');
  if (application?.progress === 'current') {
    return { label: 'Başvurunun kapanmasına', at: application.endsAt };
  }
  const upcoming = rows.find((row) => row.progress === 'upcoming');
  return upcoming ? { label: OPENS[upcoming.stage], at: upcoming.startsAt } : null;
}
