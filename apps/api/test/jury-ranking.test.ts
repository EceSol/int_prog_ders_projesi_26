import { describe, expect, it } from 'vitest';
import {
  evaluationScore,
  followsStanding,
  rankByVotes,
  rankGames,
  type RankCriterion,
} from '../src/modules/jury/jury-ranking.js';

const CRITERIA: RankCriterion[] = [
  { id: 'oynanis', minScore: 0, maxScore: 10, weight: 50, position: 0 },
  { id: 'gorsel', minScore: 0, maxScore: 10, weight: 30, position: 1 },
  { id: 'ozgun', minScore: 0, maxScore: 5, weight: 20, position: 2 },
];

const full = { oynanis: 10, gorsel: 10, ozgun: 5 };

describe('değerlendirme puanı', () => {
  it('her ölçüt kendi aralığında 0-1’e çevrilir, ağırlıkla çarpılır; en yüksek puanlar 100 eder', () => {
    expect(evaluationScore(CRITERIA, full)).toBe(100);
    expect(evaluationScore(CRITERIA, { oynanis: 0, gorsel: 0, ozgun: 0 })).toBe(0);
    // 0–5 aralıklı ölçüt yarıya gelince ağırlığının yarısını verir: 50 + 30 + 10
    expect(evaluationScore(CRITERIA, { oynanis: 10, gorsel: 10, ozgun: 2.5 })).toBe(90);
  });

  it('en düşük puanı sıfırdan büyük olan ölçüt aralığın başından sayılır', () => {
    const criteria: RankCriterion[] = [{ id: 'a', minScore: 1, maxScore: 5, weight: 100, position: 0 }];
    expect(evaluationScore(criteria, { a: 1 })).toBe(0);
    expect(evaluationScore(criteria, { a: 3 })).toBe(50);
    expect(evaluationScore(criteria, { a: 5 })).toBe(100);
  });

  it('aralık dışı bozuk değer uca çekilir; puan 0–100 dışına çıkmaz', () => {
    expect(evaluationScore(CRITERIA, { oynanis: 99, gorsel: 99, ozgun: 99 })).toBe(100);
    expect(evaluationScore(CRITERIA, { oynanis: -4, gorsel: -4, ozgun: -4 })).toBe(0);
  });
});

describe('oyun sıralaması', () => {
  it('gönderilmiş değerlendirmelerin ortalamasına göre sıralar, iki ondalığa yuvarlar', () => {
    const ranked = rankGames(
      CRITERIA,
      ['a', 'b'],
      [
        { gameId: 'a', scores: full },
        { gameId: 'a', scores: { oynanis: 5, gorsel: 5, ozgun: 0 } },
        { gameId: 'b', scores: { oynanis: 8, gorsel: 8, ozgun: 4 } },
      ],
    );
    expect(ranked.map((game) => [game.gameId, game.rank, game.score])).toEqual([
      ['b', 1, 80],
      ['a', 2, 70],
    ]);
    expect(ranked[1]?.evaluationCount).toBe(2);
  });

  it('hiç değerlendirmesi olmayan oyunun sırası ve puanı yoktur; listenin sonunda kalır', () => {
    const ranked = rankGames(CRITERIA, ['a', 'b'], [{ gameId: 'b', scores: full }]);
    expect(ranked.map((game) => [game.gameId, game.rank, game.score])).toEqual([
      ['b', 1, 100],
      ['a', null, null],
    ]);
  });

  it('ağırlıklar eşitse eşit puanda panelde önce dizilen ölçütün ortalaması belirler', () => {
    const even: RankCriterion[] = [
      { id: 'x', minScore: 0, maxScore: 10, weight: 50, position: 0 },
      { id: 'y', minScore: 0, maxScore: 10, weight: 50, position: 1 },
    ];
    const ranked = rankGames(
      even,
      ['kisa', 'uzun'],
      [
        { gameId: 'kisa', scores: { x: 4, y: 8 } }, // 60
        { gameId: 'uzun', scores: { x: 8, y: 4 } }, // 60
      ],
    );
    expect(ranked.map((game) => [game.gameId, game.score, game.rank, game.tied])).toEqual([
      ['uzun', 60, 1, false],
      ['kisa', 60, 2, false],
    ]);
  });

  it('ağırlığı yüksek ölçüt, ağırlığı düşükten önce bakılır', () => {
    const criteria: RankCriterion[] = [
      { id: 'dusuk', minScore: 0, maxScore: 10, weight: 40, position: 0 },
      { id: 'yuksek', minScore: 0, maxScore: 10, weight: 60, position: 1 },
    ];
    const ranked = rankGames(
      criteria,
      ['a', 'b'],
      [
        { gameId: 'a', scores: { dusuk: 10, yuksek: 5 } }, // 40 + 30 = 70
        { gameId: 'b', scores: { dusuk: 2.5, yuksek: 10 } }, // 10 + 60 = 70
      ],
    );
    expect(ranked.map((game) => [game.gameId, game.score])).toEqual([
      ['b', 70],
      ['a', 70],
    ]);
    expect(ranked.map((game) => game.rank)).toEqual([1, 2]);
  });

  it('her şey eşitse oyunlar aynı sırayı paylaşır (1, 2, 2, 4) ve eşit olarak işaretlenir', () => {
    const ranked = rankGames(
      CRITERIA,
      ['a', 'b', 'c', 'd'],
      [
        { gameId: 'a', scores: full },
        { gameId: 'b', scores: { oynanis: 5, gorsel: 5, ozgun: 2 } },
        { gameId: 'c', scores: { oynanis: 5, gorsel: 5, ozgun: 2 } },
        { gameId: 'd', scores: { oynanis: 1, gorsel: 1, ozgun: 1 } },
      ],
    );
    expect(ranked.map((game) => [game.gameId, game.rank, game.tied])).toEqual([
      ['a', 1, false],
      ['b', 2, true],
      ['c', 2, true],
      ['d', 4, false],
    ]);
  });

  it('girdi sırası sonucu değiştirmez', () => {
    const evaluations = [
      { gameId: 'a', scores: { oynanis: 7, gorsel: 7, ozgun: 3 } },
      { gameId: 'b', scores: { oynanis: 9, gorsel: 2, ozgun: 1 } },
      { gameId: 'a', scores: { oynanis: 6, gorsel: 9, ozgun: 5 } },
    ];
    const first = rankGames(CRITERIA, ['a', 'b'], evaluations);
    const second = rankGames(CRITERIA, ['b', 'a'], [...evaluations].reverse());
    expect(second).toEqual(first);
  });
});

describe('halk oyu sıralaması', () => {
  it('oy sayısı yüksek olan önce; eşit sayı aynı sırayı paylaşır; oyu olmayanın sırası yoktur', () => {
    const ranked = rankByVotes([
      { gameId: 'a', votes: 3 },
      { gameId: 'b', votes: 7 },
      { gameId: 'c', votes: 3 },
      { gameId: 'd', votes: 0 },
    ]);
    expect(ranked.map((entry) => [entry.gameId, entry.rank, entry.tied])).toEqual([
      ['b', 1, false],
      ['a', 2, true],
      ['c', 2, true],
      ['d', null, false],
    ]);
  });
});

describe('kazanan seçimi sıralamaya uyuyor mu', () => {
  const rankOf = new Map<string, number | null>([
    ['a', 1],
    ['b', 2],
    ['c', 2],
    ['d', 4],
    ['e', null],
  ]);

  it('sıralamayı izleyen ve eşit sıradakileri kendi aralarında dizen seçim uyar', () => {
    expect(followsStanding(['a', 'b', 'c'], rankOf)).toBe(true);
    expect(followsStanding(['a', 'c', 'b'], rankOf)).toBe(true);
    expect(followsStanding(['a'], rankOf)).toBe(true);
    expect(followsStanding([], rankOf)).toBe(true);
  });

  it('daha düşük sıralı oyunu öne almak ya da sırası olmayan oyunu seçmek uymaz', () => {
    expect(followsStanding(['b', 'a'], rankOf)).toBe(false);
    expect(followsStanding(['c'], rankOf)).toBe(false);
    expect(followsStanding(['a', 'd'], rankOf)).toBe(false);
    expect(followsStanding(['e'], rankOf)).toBe(false);
    expect(followsStanding(['bilinmeyen'], rankOf)).toBe(false);
  });
});
