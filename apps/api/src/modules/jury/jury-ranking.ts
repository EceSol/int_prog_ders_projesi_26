/**
 * Jüri puanı ve sıralama. Saf hesap: veritabanına dokunmaz, bu yüzden tek başına test edilir.
 *
 * Bir değerlendirmenin puanı 0–100'dür: her ölçütün puanı kendi aralığında 0–1'e çevrilir (en düşük puan 0,
 * en yüksek 1), ağırlıkla çarpılır ve toplanır. Aralıkları farklı ölçütler (0–10 ile 0–5) böylece aynı
 * ölçekte toplanır. Bir oyunun puanı, gönderilmiş değerlendirmelerinin ortalamasıdır; iki ondalığa yuvarlanır
 * ve karşılaştırma bu yuvarlanmış değerle yapılır (ekranda görünen puan sıralamayı belirleyen puandır).
 *
 * Eşitlik kuralı: puanlar eşitse ağırlığı en yüksek ölçütün ortalaması yüksek olan öne geçer; o da eşitse
 * sıradaki ağırlıklı ölçüte bakılır. Ağırlıkları eşit ölçütlerde panelde dizildiği sıra geçerlidir. Hepsi eşitse
 * oyunlar aynı sırayı paylaşır (1, 2, 2, 4): kazananı organizatör seçer.
 */

export interface RankCriterion {
  id: string;
  minScore: number;
  maxScore: number;
  weight: number;
  position: number;
}

/** Gönderilmiş bir değerlendirme: anahtar ölçüt kimliği, değer ham puan. */
export interface RankEvaluation {
  gameId: string;
  scores: Readonly<Record<string, number>>;
}

export interface RankedGame {
  gameId: string;
  /** Yarışma sırası (1, 2, 2, 4). Hiç gönderilmiş değerlendirmesi olmayan oyunun sırası yoktur. */
  rank: number | null;
  /** Aynı sırayı paylaştığı başka bir oyun var. */
  tied: boolean;
  /** 0–100, iki ondalık. */
  score: number | null;
  /** Ölçüt başına 0–100 ortalama (eşitlik bozmada kullanılan değerler). */
  criterionAverages: Record<string, number>;
  evaluationCount: number;
}

const round2 = (value: number) => Math.round(value * 100) / 100;

/** Ölçütün puanını 0–1 aralığına çevirir. Aralık dışı (bozuk) değer uç değere çekilir. */
function fraction(criterion: RankCriterion, score: number) {
  const span = criterion.maxScore - criterion.minScore;
  if (span <= 0) return 0;
  return Math.min(1, Math.max(0, (score - criterion.minScore) / span));
}

/** Tek bir değerlendirmenin 0–100 puanı. Eksik ölçüt 0 sayılmaz: gönderilmiş değerlendirmede hepsi dolu olmalı. */
export function evaluationScore(
  criteria: readonly RankCriterion[],
  scores: Readonly<Record<string, number>>,
) {
  const total = criteria.reduce((sum, criterion) => sum + criterion.weight, 0);
  if (total <= 0) return 0;
  const weighted = criteria.reduce((sum, criterion) => {
    const score = scores[criterion.id];
    return score === undefined ? sum : sum + criterion.weight * fraction(criterion, score);
  }, 0);
  return (100 * weighted) / total;
}

const mean = (values: readonly number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;

/** Ağırlığı yüksek ölçüt önce; ağırlık eşitse panelde önce dizilen. */
function tieBreakOrder(criteria: readonly RankCriterion[]) {
  return [...criteria].sort(
    (a, b) => b.weight - a.weight || a.position - b.position || a.id.localeCompare(b.id),
  );
}

export function rankGames(
  criteria: readonly RankCriterion[],
  gameIds: readonly string[],
  evaluations: readonly RankEvaluation[],
): RankedGame[] {
  const order = tieBreakOrder(criteria);
  const byGame = new Map<string, RankEvaluation[]>();
  for (const evaluation of evaluations) {
    const list = byGame.get(evaluation.gameId) ?? [];
    list.push(evaluation);
    byGame.set(evaluation.gameId, list);
  }

  const games: RankedGame[] = gameIds.map((gameId) => {
    const own = byGame.get(gameId) ?? [];
    if (own.length === 0) {
      return { gameId, rank: null, tied: false, score: null, criterionAverages: {}, evaluationCount: 0 };
    }
    const averages: Record<string, number> = {};
    for (const criterion of criteria) {
      const values = own.flatMap((evaluation) => {
        const score = evaluation.scores[criterion.id];
        return score === undefined ? [] : [100 * fraction(criterion, score)];
      });
      averages[criterion.id] = values.length > 0 ? round2(mean(values)) : 0;
    }
    return {
      gameId,
      rank: null,
      tied: false,
      score: round2(mean(own.map((evaluation) => evaluationScore(criteria, evaluation.scores)))),
      criterionAverages: averages,
      evaluationCount: own.length,
    };
  });

  /** Büyük olan öne geçer: önce puan, sonra eşitlik ölçütleri sırayla. */
  const compare = (a: RankedGame, b: RankedGame) => {
    if (a.score !== b.score) return (b.score ?? -1) - (a.score ?? -1);
    for (const criterion of order) {
      const difference = (b.criterionAverages[criterion.id] ?? 0) - (a.criterionAverages[criterion.id] ?? 0);
      if (difference !== 0) return difference;
    }
    return 0;
  };

  const scored = games.filter((game) => game.score !== null).sort(compare);
  scored.forEach((game, index) => {
    const previous = scored[index - 1];
    const sameAsPrevious = previous !== undefined && compare(previous, game) === 0;
    game.rank = sameAsPrevious ? previous.rank : index + 1;
    if (sameAsPrevious) {
      game.tied = true;
      previous.tied = true;
    }
  });
  return [...scored, ...games.filter((game) => game.score === null)];
}

/** Halk oyu sıralaması: oy sayısı yüksek olan önce, eşit sayı aynı sırayı paylaşır. Oyu olmayanın sırası yoktur. */
export function rankByVotes(entries: readonly { gameId: string; votes: number }[]) {
  const sorted = [...entries].sort((a, b) => b.votes - a.votes);
  const ranked: { gameId: string; votes: number; rank: number | null; tied: boolean }[] = [];
  sorted.forEach((entry, index) => {
    if (entry.votes <= 0) {
      ranked.push({ ...entry, rank: null, tied: false });
      return;
    }
    const previous = ranked[index - 1];
    const sameAsPrevious = previous?.rank != null && previous.votes === entry.votes;
    ranked.push({ ...entry, rank: sameAsPrevious ? previous.rank : index + 1, tied: sameAsPrevious });
    if (sameAsPrevious && previous) previous.tied = true;
  });
  return ranked;
}

/**
 * Seçilen kazananlar sıralamaya uyuyor mu? i. sıradaki oyunun sırası en fazla i olmalı. Eşit sıradaki oyunlar
 * kendi aralarında istenen düzende dizilebilir; başka bir şey (daha düşük sıralı oyunu öne almak, sırası
 * olmayan oyunu seçmek) sıralamadan sapmadır ve gerekçe ister.
 */
export function followsStanding(picks: readonly string[], rankOf: ReadonlyMap<string, number | null>) {
  return picks.every((gameId, index) => {
    const rank = rankOf.get(gameId);
    return rank !== undefined && rank !== null && rank <= index + 1;
  });
}
