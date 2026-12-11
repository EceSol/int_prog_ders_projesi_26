import type { Category } from '@gamejam/shared';

/**
 * Puanlama ve sıralama: saf fonksiyonlar, veritabanına dokunmaz.
 * Aynı girdi (girdinin sırası ne olursa olsun) her zaman aynı listeyi verir; test bunu doğrular.
 */

export interface RankingCriterion {
  id: string;
  minScore: number;
  maxScore: number;
  /** Yüzde ağırlık. */
  weight: number;
}

export interface RankingSettings {
  scoreThreshold: number;
  scoreGapAlert: number;
  priorityClassYears: readonly number[];
  priorityClassPoints: number;
  previousRejectionPoints: number;
  /** 'priority' | 'gpa' | 'submitted_at' sırasıyla; tanınmayan değer yok sayılır. */
  tieBreakers: readonly string[];
}

export interface RankingQuota {
  capacity: number;
  waitlistCapacity: number;
}

export interface RankingCandidate {
  applicationId: string;
  /** Başvuru numarası: bütün ölçütler eşit kalırsa son çare. */
  number: number;
  category: Category;
  classYear: number;
  gpa: number;
  submittedAt: Date;
  previousRejection: boolean;
  /** Gönderilmiş puanlar: her değerlendirici için ölçüt kimliği → puan. */
  evaluations: readonly Record<string, number>[];
}

export type RankedOutcome = 'selected' | 'waitlisted' | 'rejected';

export interface RankedEntry {
  applicationId: string;
  category: Category;
  outcome: RankedOutcome;
  rank: number;
  /** Öncelik puanları eklenmiş toplam puan. */
  score: number;
  breakdown: Record<string, number>;
}

/** Ölçüt ortalamasının döküm anahtarı. */
export const criterionKey = (criterionId: string) => `criterion:${criterionId}`;

export const round2 = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;

/** Bir değerlendiricinin puanları, 0–100'e ölçeklenmiş ağırlıklı toplam. */
function weightedBase(
  scores: Record<string, number>,
  criteria: readonly RankingCriterion[],
  totalWeight: number,
) {
  let sum = 0;
  for (const criterion of criteria) {
    const score = scores[criterion.id] ?? criterion.minScore;
    sum += (criterion.weight * (score - criterion.minScore)) / (criterion.maxScore - criterion.minScore);
  }
  return (100 * sum) / totalWeight;
}

export function rankCandidates(
  candidates: readonly RankingCandidate[],
  criteria: readonly RankingCriterion[],
  settings: RankingSettings,
  quotas: Readonly<Record<Category, RankingQuota>>,
): RankedEntry[] {
  const totalWeight = criteria.reduce((sum, criterion) => sum + criterion.weight, 0);
  if (totalWeight <= 0) throw new Error('Ölçüt ağırlıkları toplamı sıfır');

  const scored = candidates.map((candidate) => {
    const count = candidate.evaluations.length;
    const evaluatorBases = candidate.evaluations.map((scores) => weightedBase(scores, criteria, totalWeight));
    const base = round2(count === 0 ? 0 : evaluatorBases.reduce((sum, value) => sum + value, 0) / count);
    const gap = count < 2 ? 0 : round2(Math.max(...evaluatorBases) - Math.min(...evaluatorBases));
    const classPoints = settings.priorityClassYears.includes(candidate.classYear)
      ? settings.priorityClassPoints
      : 0;
    const rejectionPoints = candidate.previousRejection ? settings.previousRejectionPoints : 0;
    const breakdown: Record<string, number> = {
      base,
      evaluatorCount: count,
      gap,
      disputed: gap > settings.scoreGapAlert ? 1 : 0,
      priorityClass: classPoints > 0 ? 1 : 0,
      priorityClassPoints: classPoints,
      previousRejection: candidate.previousRejection ? 1 : 0,
      previousRejectionPoints: rejectionPoints,
      belowThreshold: base < settings.scoreThreshold ? 1 : 0,
    };
    for (const criterion of criteria) {
      const average =
        count === 0
          ? criterion.minScore
          : candidate.evaluations.reduce(
              (sum, scores) => sum + (scores[criterion.id] ?? criterion.minScore),
              0,
            ) / count;
      breakdown[criterionKey(criterion.id)] = round2(
        (100 * (average - criterion.minScore)) / (criterion.maxScore - criterion.minScore),
      );
    }
    return {
      candidate,
      breakdown,
      total: round2(base + classPoints + rejectionPoints),
      hasPriority: classPoints + rejectionPoints > 0,
      belowThreshold: base < settings.scoreThreshold,
    };
  });
  type Scored = (typeof scored)[number];

  const compare = (a: Scored, b: Scored) => {
    if (a.total !== b.total) return b.total - a.total;
    for (const breaker of settings.tieBreakers) {
      if (breaker === 'priority' && a.hasPriority !== b.hasPriority) return a.hasPriority ? -1 : 1;
      if (breaker === 'gpa' && a.candidate.gpa !== b.candidate.gpa) return b.candidate.gpa - a.candidate.gpa;
      if (breaker === 'submitted_at') {
        const difference = a.candidate.submittedAt.getTime() - b.candidate.submittedAt.getTime();
        if (difference !== 0) return difference;
      }
    }
    return a.candidate.number - b.candidate.number;
  };

  const result: RankedEntry[] = [];
  for (const category of ['programmer', 'designer'] as const) {
    const inCategory = scored.filter((item) => item.candidate.category === category);
    // Eşiği geçenler önde sıralanır; eşik altındakiler toplam puanları yüksek olsa da sona gider.
    const ordered = [
      ...inCategory.filter((item) => !item.belowThreshold).sort(compare),
      ...inCategory.filter((item) => item.belowThreshold).sort(compare),
    ];
    const quota = quotas[category];
    ordered.forEach((item, index) => {
      const outcome: RankedOutcome = item.belowThreshold
        ? 'rejected'
        : index < quota.capacity
          ? 'selected'
          : index < quota.capacity + quota.waitlistCapacity
            ? 'waitlisted'
            : 'rejected';
      result.push({
        applicationId: item.candidate.applicationId,
        category,
        outcome,
        rank: index + 1,
        score: item.total,
        breakdown: item.breakdown,
      });
    });
  }
  return result;
}
