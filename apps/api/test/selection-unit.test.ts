import { describe, expect, it } from 'vitest';
import { CircuitBreaker } from '../src/modules/selection/circuit-breaker.js';
import { csvCell, neutralizeFormula, toCsv } from '../src/modules/selection/csv.js';
import {
  criterionKey,
  type RankingCandidate,
  type RankingSettings,
  rankCandidates,
} from '../src/modules/selection/ranking.js';

const CRITERIA = [
  { id: 'teknik', minScore: 0, maxScore: 10, weight: 60 },
  { id: 'motivasyon', minScore: 0, maxScore: 10, weight: 40 },
];
const SETTINGS: RankingSettings = {
  scoreThreshold: 0,
  scoreGapAlert: 30,
  priorityClassYears: [2, 3],
  priorityClassPoints: 5,
  previousRejectionPoints: 5,
  tieBreakers: ['priority', 'gpa', 'submitted_at'],
};
const QUOTAS = {
  programmer: { capacity: 2, waitlistCapacity: 1 },
  designer: { capacity: 1, waitlistCapacity: 1 },
};

let counter = 0;
function candidate(id: string, scores: [number, number][], overrides: Partial<RankingCandidate> = {}) {
  counter += 1;
  return {
    applicationId: id,
    number: counter,
    category: 'programmer',
    classYear: 1,
    gpa: 3,
    submittedAt: new Date('2026-03-01T10:00:00Z'),
    previousRejection: false,
    evaluations: scores.map(([technical, motivation]) => ({ teknik: technical, motivasyon: motivation })),
    ...overrides,
  } satisfies RankingCandidate;
}

const outcomes = (entries: ReturnType<typeof rankCandidates>) =>
  entries.map((entry) => `${entry.category}:${entry.rank}:${entry.applicationId}:${entry.outcome}`);

describe('puan hesabı', () => {
  it('her ölçütün ortalamasını 0–100’e ölçekler, ağırlıkla toplar, iki ondalığa yuvarlar', () => {
    // Teknik: (8+6)/2 = 7 → 70; motivasyon: (9+9)/2 = 9 → 90; 0,6·70 + 0,4·90 = 78
    const [entry] = rankCandidates(
      [
        candidate('a', [
          [8, 9],
          [6, 9],
        ]),
      ],
      CRITERIA,
      SETTINGS,
      QUOTAS,
    );
    expect(entry?.breakdown.base).toBe(78);
    expect(entry?.score).toBe(78);
    expect(entry?.breakdown[criterionKey('teknik')]).toBe(70);
    expect(entry?.breakdown[criterionKey('motivasyon')]).toBe(90);
  });

  it('farklı aralıklı ölçütleri aynı ölçeğe getirir', () => {
    const criteria = [
      { id: 'teknik', minScore: 1, maxScore: 5, weight: 50 },
      { id: 'motivasyon', minScore: 0, maxScore: 100, weight: 50 },
    ];
    // Teknik 3 → (3−1)/4 = %50; motivasyon 80 → %80 → 65
    const [entry] = rankCandidates([candidate('a', [[3, 80]])], criteria, SETTINGS, QUOTAS);
    expect(entry?.breakdown.base).toBe(65);
  });

  it('öncelikli sınıf ve önceki ret puanını toplama ekler, temel puanı bozmaz', () => {
    const [entry] = rankCandidates(
      [candidate('a', [[5, 5]], { classYear: 2, previousRejection: true })],
      CRITERIA,
      SETTINGS,
      QUOTAS,
    );
    expect(entry).toMatchObject({ score: 60 });
    expect(entry?.breakdown).toMatchObject({
      base: 50,
      priorityClassPoints: 5,
      previousRejectionPoints: 5,
      priorityClass: 1,
      previousRejection: 1,
    });
  });

  it('değerlendiriciler arası fark eşiği aşarsa "tartışmalı" der, aşmazsa demez', () => {
    // 1. kişi 100, 2. kişi 60 → fark 40 > 30
    const [wide] = rankCandidates(
      [
        candidate('a', [
          [10, 10],
          [6, 6],
        ]),
      ],
      CRITERIA,
      SETTINGS,
      QUOTAS,
    );
    expect(wide?.breakdown).toMatchObject({ gap: 40, disputed: 1 });
    const [narrow] = rankCandidates(
      [
        candidate('a', [
          [10, 10],
          [8, 8],
        ]),
      ],
      CRITERIA,
      SETTINGS,
      QUOTAS,
    );
    expect(narrow?.breakdown).toMatchObject({ gap: 20, disputed: 0 });
    // Tam eşikte (30) tartışmalı değil: "büyükse" işaretlenir.
    const [exact] = rankCandidates(
      [
        candidate('a', [
          [10, 10],
          [7, 7],
        ]),
      ],
      CRITERIA,
      SETTINGS,
      QUOTAS,
    );
    expect(exact?.breakdown).toMatchObject({ gap: 30, disputed: 0 });
  });
});

describe('sıralama', () => {
  const people = [
    candidate('ali', [[9, 9]]),
    candidate('ayse', [[8, 8]]),
    candidate('can', [[7, 7]]),
    candidate('deniz', [[6, 6]]),
    candidate('ece', [[2, 2]]),
    candidate('tasarim-1', [[9, 9]], { category: 'designer' }),
    candidate('tasarim-2', [[5, 5]], { category: 'designer' }),
    candidate('tasarim-3', [[3, 3]], { category: 'designer' }),
  ];

  it('kategori bazında dizer; ilk kontenjan asil, sonraki yedek, kalanı ret', () => {
    expect(outcomes(rankCandidates(people, CRITERIA, SETTINGS, QUOTAS))).toEqual([
      'programmer:1:ali:selected',
      'programmer:2:ayse:selected',
      'programmer:3:can:waitlisted',
      'programmer:4:deniz:rejected',
      'programmer:5:ece:rejected',
      'designer:1:tasarim-1:selected',
      'designer:2:tasarim-2:waitlisted',
      'designer:3:tasarim-3:rejected',
    ]);
  });

  it('girdinin sırası ne olursa olsun aynı listeyi verir (belirlenimci)', () => {
    const expected = rankCandidates(people, CRITERIA, SETTINGS, QUOTAS);
    for (let turn = 0; turn < 20; turn++) {
      const shuffled = [...people].sort(() => Math.random() - 0.5);
      expect(rankCandidates(shuffled, CRITERIA, SETTINGS, QUOTAS)).toEqual(expected);
    }
  });

  it('eşik altındaki toplam puanı yüksek olsa da ret olur ve sona gider', () => {
    const settings = { ...SETTINGS, scoreThreshold: 60 };
    const list = [
      candidate('esik-alti', [[5, 5]], { classYear: 2, previousRejection: true }), // temel 50, toplam 60
      candidate('esik-ustu', [[6, 6]]), // temel 60, toplam 60
    ];
    expect(outcomes(rankCandidates(list, CRITERIA, settings, QUOTAS))).toEqual([
      'programmer:1:esik-ustu:selected',
      'programmer:2:esik-alti:rejected',
    ]);
  });

  it('eşit puanda sırasıyla öncelik, not ortalaması, başvuru zamanı, başvuru numarası bakar', () => {
    const tie = (id: string, overrides: Partial<RankingCandidate>) =>
      candidate(id, [[5, 5]], { ...overrides });
    const order = (list: RankingCandidate[], settings = SETTINGS) =>
      rankCandidates(list, CRITERIA, settings, {
        ...QUOTAS,
        programmer: { capacity: 9, waitlistCapacity: 0 },
      }).map((entry) => entry.applicationId);

    // Toplamlar eşit: 55 (temel 50 + öncelik 5) ile 55 (temel 55, öncelik yok).
    const priority = [candidate('onceliksiz', [[5.5, 5.5]]), tie('oncelikli', { classYear: 2 })];
    expect(order(priority)).toEqual(['oncelikli', 'onceliksiz']);

    expect(order([tie('dusuk-not', { gpa: 2.5 }), tie('yuksek-not', { gpa: 3.8 })])).toEqual([
      'yuksek-not',
      'dusuk-not',
    ]);

    const early = new Date('2026-03-01T08:00:00Z');
    const late = new Date('2026-03-02T08:00:00Z');
    expect(order([tie('gec', { submittedAt: late }), tie('erken', { submittedAt: early })])).toEqual([
      'erken',
      'gec',
    ]);

    // Hepsi eşitse başvuru numarası küçük olan önce gelir.
    const first = tie('birinci', {});
    const second = tie('ikinci', {});
    expect(order([second, first])).toEqual(['birinci', 'ikinci']);
  });

  it('eşitlik bozucuların sırası ayardan gelir', () => {
    const prioritized = candidate('oncelikli', [[5, 5]], { gpa: 2.0, classYear: 2 });
    // Toplamlar eşit: öncelikli 50 + 5 = 55, diğeri temel 55.
    const equalTotal = candidate('yuksek-not', [[5.5, 5.5]], { gpa: 3.9 });
    const byPriority = rankCandidates([equalTotal, prioritized], CRITERIA, SETTINGS, QUOTAS);
    expect(byPriority[0]?.applicationId).toBe('oncelikli');
    const byGpa = rankCandidates(
      [equalTotal, prioritized],
      CRITERIA,
      { ...SETTINGS, tieBreakers: ['gpa'] },
      QUOTAS,
    );
    expect(byGpa[0]?.applicationId).toBe('yuksek-not');
  });
});

describe('CSV', () => {
  it('formül gibi okunabilecek hücrelerin başına kesme işareti koyar', () => {
    for (const text of ['=1+1', '+90555', '-2+3', '@SUM(A1)', '\t=1', '\r=1', ' =HYPERLINK("x")']) {
      expect(neutralizeFormula(text), text).toBe(`'${text}`);
    }
    for (const text of ['Ece Sol', 'a=b', '1+1', '']) expect(neutralizeFormula(text), text).toBe(text);
  });

  it('ayraç, tırnak ve satır sonu içeren hücreyi tırnaklar; sayıda virgül kullanır', () => {
    expect(csvCell('a;b')).toBe('"a;b"');
    expect(csvCell('o "tam" böyle')).toBe('"o ""tam"" böyle"');
    expect(csvCell('iki\nsatır')).toBe('"iki\nsatır"');
    expect(csvCell(78.5)).toBe('78,5');
    expect(csvCell(null)).toBe('');
    // Sayı olarak verilen değer formül sayılmaz.
    expect(csvCell(-3)).toBe('-3');
  });

  it('dosya UTF-8 işaretiyle başlar, ayraç noktalı virgüldür', () => {
    const csv = toCsv([
      ['Ad', 'Puan'],
      ['Çağrı', 90],
    ]);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toBe('\uFEFFAd;Puan\r\nÇağrı;90\r\n');
  });
});

describe('devre kesici', () => {
  it('art arda 3 hatadan sonra 60 saniye kapanır, süre dolunca tek deneme yapar', () => {
    let now = 1_000;
    const breaker = new CircuitBreaker({ threshold: 3, openMs: 60_000 }, () => now);
    for (let turn = 0; turn < 3; turn++) {
      expect(breaker.allow()).toBe(true);
      breaker.failure();
    }
    expect(breaker.allow()).toBe(false);
    now += 59_999;
    expect(breaker.allow()).toBe(false);
    now += 2;
    expect(breaker.allow()).toBe(true); // deneme isteği
    expect(breaker.allow()).toBe(false); // deneme sürerken ikincisi geçmez
    breaker.failure(); // deneme de başarısız: süre yeniden başlar
    now += 30_000;
    expect(breaker.allow()).toBe(false);
    now += 31_000;
    expect(breaker.allow()).toBe(true);
    breaker.success();
    expect(breaker.allow()).toBe(true);
    expect(breaker.allow()).toBe(true);
  });

  it('araya giren başarı sayacı sıfırlar: hatalar art arda olmalı', () => {
    const breaker = new CircuitBreaker({ threshold: 3, openMs: 60_000 });
    breaker.failure();
    breaker.failure();
    breaker.success();
    breaker.failure();
    breaker.failure();
    expect(breaker.allow()).toBe(true);
  });
});
