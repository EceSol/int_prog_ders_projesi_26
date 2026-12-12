import { describe, expect, it } from 'vitest';
import { attendanceRate, belowThreshold, type AttendanceValue } from './attendance.js';

const rate = (sessions: (AttendanceValue | null)[], late = 50, excusedLeavesDenominator = true) =>
  attendanceRate({ sessions, lateCountsAsPercent: late, excusedLeavesDenominator });

describe('devam oranı', () => {
  it('geldi 1, geç ayardaki yüzde, mazeretsiz ve kayıtsız 0; mazeretli paydadan düşer', () => {
    expect(rate(['present', 'late', 'excused', null])).toMatchObject({
      present: 1,
      late: 1,
      excused: 1,
      missing: 1,
      denominator: 3,
      rate: 50, // (100 + 50) ÷ 3
    });
    expect(rate(['present', 'present', 'present', 'absent']).rate).toBe(75);
    expect(rate(['present', 'present']).rate).toBe(100);
    expect(rate(['absent', null]).rate).toBe(0);
  });

  it('geç sayılma yüzdesi ayardan gelir', () => {
    expect(rate(['late', 'late'], 100).rate).toBe(100);
    expect(rate(['late', 'present'], 0).rate).toBe(50);
    expect(rate(['late', 'absent'], 80).rate).toBe(40);
  });

  it('ayar kapalıysa mazeretli oturum paydada kalır', () => {
    expect(rate(['present', 'excused'], 50, true).rate).toBe(100);
    expect(rate(['present', 'excused'], 50, false).rate).toBe(50);
  });

  it('sayılacak oturum yoksa oran yoktur ve uyarı verilmez', () => {
    expect(rate([]).rate).toBeNull();
    expect(rate(['excused', 'excused']).rate).toBeNull();
    expect(belowThreshold(null, 70)).toBe(false);
  });

  it('eşik tam eşitse altında sayılmaz', () => {
    expect(belowThreshold(70, 70)).toBe(false);
    expect(belowThreshold(69.9, 70)).toBe(true);
    // 2 oturum, biri geç: (100 + 40) ÷ 2 = 70 → eşikte, uyarı yok
    expect(belowThreshold(rate(['present', 'late'], 40).rate, 70)).toBe(false);
  });
});
