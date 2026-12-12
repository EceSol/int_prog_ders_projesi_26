import { describe, expect, it } from 'vitest';
import {
  amountKurus,
  earningTotalKurus,
  eventCostKurus,
  formatKurus,
  type LedgerRow,
  parseLiraToKurus,
  totalsByUser,
} from './earnings.js';

describe('hakediş tutarı', () => {
  it('dakika × saatlik ücret ÷ 60; yarım kuruş yukarı yuvarlanır', () => {
    expect(amountKurus(120, 15_000)).toBe(30_000);
    expect(amountKurus(90, 10_001)).toBe(15_002); // 15001,5 → 15002
    expect(amountKurus(1, 10_000)).toBe(167); // 166,67
    expect(amountKurus(1, 7_000)).toBe(117); // 116,67
    expect(amountKurus(1, 6_029)).toBe(100); // 100,48 → aşağı
    expect(amountKurus(1, 6_030)).toBe(101); // 100,5 → tam yarım, yukarı
    expect(amountKurus(0, 10_000)).toBe(0);
    expect(amountKurus(60, 0)).toBe(0);
  });

  it('eksi, kesirli ve güvenli aralık dışı girdiyi reddeder', () => {
    expect(() => amountKurus(-1, 100)).toThrow(RangeError);
    expect(() => amountKurus(1.5, 100)).toThrow(RangeError);
    expect(() => amountKurus(10, -100)).toThrow(RangeError);
    expect(() => amountKurus(10, Number.NaN)).toThrow(RangeError);
  });

  it('düzeltmeler zincirlenince toplam, son sürenin tutarına eşit olur', () => {
    const rate = 12_345;
    const steps = [95, 100, 77, 120];
    let total = amountKurus(steps[0]!, rate);
    for (let index = 1; index < steps.length; index++) {
      total += amountKurus(steps[index]!, rate) - amountKurus(steps[index - 1]!, rate);
    }
    expect(total).toBe(amountKurus(120, rate));
  });
});

describe('para biçimi', () => {
  it('1.234,50 TL biçiminde yazar', () => {
    expect(formatKurus(123_450)).toBe('1.234,50 TL');
    expect(formatKurus(0)).toBe('0,00 TL');
    expect(formatKurus(5)).toBe('0,05 TL');
    expect(formatKurus(100_000_000)).toBe('1.000.000,00 TL');
    expect(formatKurus(-6_000)).toBe('-60,00 TL');
  });

  it('Türkçe yazılmış tutarı kuruşa çevirir', () => {
    expect(parseLiraToKurus('1.234,50')).toBe(123_450);
    expect(parseLiraToKurus('1234,5')).toBe(123_450);
    expect(parseLiraToKurus('1234.50')).toBe(123_450);
    expect(parseLiraToKurus('1.234')).toBe(123_400);
    expect(parseLiraToKurus(' 150 TL ')).toBe(15_000);
    expect(parseLiraToKurus('0,05')).toBe(5);
    for (const bad of ['', 'abc', '-5', '1,234,5', '12,345', '1e3']) {
      expect(parseLiraToKurus(bad), bad).toBeUndefined();
    }
  });
});

describe('defter toplamları', () => {
  const rows: LedgerRow[] = [
    { userId: 'ali', status: 'approved', amountKurus: 24_000, adjustmentKurus: 6_000 },
    { userId: 'ali', status: 'paid', amountKurus: 10_000, adjustmentKurus: -2_500 },
    { userId: 'veli', status: 'approved', amountKurus: 5_000, adjustmentKurus: 0 },
    { userId: 'veli', status: 'pending', amountKurus: null, adjustmentKurus: 0 },
  ];

  it('onaysız satır borç sayılmaz; kişi toplamı onaylı tutar + düzeltmelerdir', () => {
    expect(earningTotalKurus(rows[3]!)).toBe(0);
    expect(earningTotalKurus(rows[0]!)).toBe(30_000);
    expect(Object.fromEntries(totalsByUser(rows))).toEqual({ ali: 37_500, veli: 5_000 });
  });

  it('etkinlik maliyeti kişi toplamlarının toplamıdır', () => {
    const people = [...totalsByUser(rows).values()].reduce((sum, value) => sum + value, 0);
    expect(eventCostKurus(rows)).toBe(people);
    expect(eventCostKurus(rows)).toBe(42_500);
    expect(eventCostKurus([])).toBe(0);
  });
});
