import type { Category } from '@gamejam/shared';

/**
 * Puanlama ve sıralama: saf fonksiyonlar, veritabanına dokunmaz.
 * Aynı girdi (girdinin sırası ne olursa olsun) her zaman aynı listeyi verir; test bunu doğrular.
 * Ağırlıklı toplamlar tam sayı (BigInt) kesirleriyle yapılır: kayan noktalı toplam sıraya duyarlıdır ve
 * 7,575 gibi yuvarlama sınırındaki bir puan ölçüt sırasına göre 7,57 ya da 7,58 çıkabilir.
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

/** Puan farkı binde birlik tam sayıya çevrilir (gerçek puanlar tam sayıdır; 5,5 gibi değerler de tam kalsın diye). */
const milli = (value: number) => BigInt(Math.round(value * 1000));

/** Yüzdeye çevrilmiş kesri (pay / payda) iki ondalığa, .5 yukarı olacak biçimde yuvarlar. */
function roundHundredths(numerator: bigint, denominator: bigint): number {
  return Number((2n * numerator * 100n + denominator) / (2n * denominator)) / 100;
}

export function rankCandidates(
  candidates: readonly RankingCandidate[],
  criteria: readonly RankingCriterion[],
  settings: RankingSettings,
  quotas: Readonly<Record<Category, RankingQuota>>,
): RankedEntry[] {
  const totalWeight = criteria.reduce((sum, criterion) => sum + criterion.weight, 0);
  if (totalWeight <= 0) throw new Error('Ölçüt ağırlıkları toplamı sıfır');

  // Bir değerlendiricinin 0–100 puanı = 100 · Σ ağırlık · (puan − en düşük) / aralık / toplam ağırlık.
  // Ortak payda (aralıkların çarpımı) ile pay tam sayı olur; toplamın sırası sonucu değiştiremez.
  const ranges = criteria.map((criterion) => {
    if (criterion.maxScore <= criterion.minScore) throw new Error('Ölçüt puan aralığı geçersiz');
    return milli(criterion.maxScore - criterion.minScore);
  });
  const commonRange = ranges.reduce((product, range) => product * range, 1n);
  const scale = commonRange * BigInt(totalWeight);
  const numeratorOf = (scores: Record<string, number>) =>
    criteria.reduce(
      (sum, criterion, index) =>
        sum +
        BigInt(criterion.weight) *
          milli((scores[criterion.id] ?? criterion.minScore) - criterion.minScore) *
          (commonRange / ranges[index]!),
      0n,
    );

  const scored = candidates.map((candidate) => {
    const count = candidate.evaluations.length;
    const numerators = candidate.evaluations.map(numeratorOf);
    const sum = numerators.reduce((total, value) => total + value, 0n);
    const base = count === 0 ? 0 : roundHundredths(100n * sum, BigInt(count) * scale);
    const highest = numerators.reduce((top, value) => (value > top ? value : top), numerators[0] ?? 0n);
    const lowest = numerators.reduce((low, value) => (value < low ? value : low), numerators[0] ?? 0n);
    const gap = count < 2 ? 0 : roundHundredths(100n * (highest - lowest), scale);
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
    criteria.forEach((criterion, index) => {
      // Ölçütün değerlendiriciler arasındaki ortalaması, 0–100'e ölçeklenmiş.
      const above = candidate.evaluations.reduce(
        (total, scores) => total + milli((scores[criterion.id] ?? criterion.minScore) - criterion.minScore),
        0n,
      );
      breakdown[criterionKey(criterion.id)] =
        count === 0 ? 0 : roundHundredths(100n * above, BigInt(count) * ranges[index]!);
    });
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
