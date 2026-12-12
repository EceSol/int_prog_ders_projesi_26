import { describe, expect, it } from 'vitest';
import { attendanceSessionInputSchema, manualAttendanceSchema } from './attendance.js';
import { adjustEarningSchema, payEarningSchema, rateInputSchema } from './earning.js';
import { feedbackInputSchema, materialInputSchema, trainingInputSchema } from './training.js';
import { trainingDateTimeSchema } from './training-time.js';

const ID = '3f6d3a2e-8f0b-4f5e-9d0e-0c5a4d9b1a11';

describe('eğitim tarihleri', () => {
  it('datetime-local değerini İstanbul saati sayar, UTC olarak döndürür', () => {
    expect(trainingDateTimeSchema.parse('2026-03-01T10:00').toISOString()).toBe('2026-03-01T07:00:00.000Z');
    expect(trainingDateTimeSchema.parse('2026-03-01').toISOString()).toBe('2026-02-28T21:00:00.000Z');
    expect(trainingDateTimeSchema.parse('2026-03-01T07:00:00Z').toISOString()).toBe(
      '2026-03-01T07:00:00.000Z',
    );
    expect(trainingDateTimeSchema.parse('2026-03-01T10:00:00+03:00').toISOString()).toBe(
      '2026-03-01T07:00:00.000Z',
    );
    for (const bad of [
      '',
      'yarın',
      '2026-02-31T10:00',
      '2026-13-01',
      '1999-01-01T10:00',
      '2026-03-01T25:00',
    ]) {
      expect(trainingDateTimeSchema.safeParse(bad).success, bad).toBe(false);
    }
  });

  it('eğitim bitişi başlangıçtan sonra olmalı ve 24 saati aşmamalı', () => {
    const base = { title: 'Unity', startsAt: '2026-03-01T10:00' };
    expect(trainingInputSchema.safeParse({ ...base, endsAt: '2026-03-01T12:00' }).success).toBe(true);
    expect(trainingInputSchema.safeParse({ ...base, endsAt: '2026-03-01T10:00' }).success).toBe(false);
    expect(trainingInputSchema.safeParse({ ...base, endsAt: '2026-03-01T09:00' }).success).toBe(false);
    expect(trainingInputSchema.safeParse({ ...base, endsAt: '2026-03-03T10:00' }).success).toBe(false);
    expect(trainingInputSchema.safeParse({ ...base, title: 'U', endsAt: '2026-03-01T12:00' }).success).toBe(
      false,
    );
  });
});

describe('materyal ve değerlendirme', () => {
  it('materyal ya metin ya da https bağlantı olur; ikisi ya da hiçbiri olmaz', () => {
    const ok = (value: object) =>
      materialInputSchema.safeParse({ kind: 'note', title: 'Not', ...value }).success;
    expect(ok({ body: 'Metin' })).toBe(true);
    expect(ok({ url: 'https://ornek.test/a' })).toBe(true);
    expect(ok({ body: 'Metin', url: '' })).toBe(true); // formdaki boş kutu verilmemiş sayılır
    expect(ok({})).toBe(false);
    expect(ok({ body: 'Metin', url: 'https://ornek.test' })).toBe(false);
    expect(ok({ url: 'http://ornek.test' })).toBe(false);
    expect(ok({ url: 'javascript:alert(1)' })).toBe(false);
    expect(materialInputSchema.safeParse({ kind: 'exe', title: 'Not', body: 'x' }).success).toBe(false);
  });

  it('puan 1–5 tam sayı; form metni de kabul edilir', () => {
    expect(feedbackInputSchema.parse({ rating: '4' })).toEqual({ rating: 4, comment: '' });
    for (const bad of [0, 6, 2.5, 'iyi', null]) {
      expect(feedbackInputSchema.safeParse({ rating: bad }).success, String(bad)).toBe(false);
    }
  });
});

describe('hakediş ve yoklama girdileri', () => {
  it('düzeltme gerekçesiz olmaz', () => {
    expect(adjustEarningSchema.safeParse({ newMinutes: 90 }).success).toBe(false);
    expect(adjustEarningSchema.safeParse({ newMinutes: 90, reason: 'abc' }).success).toBe(false);
    expect(adjustEarningSchema.safeParse({ newMinutes: 90, reason: 'Süre uzadı' }).success).toBe(true);
    expect(adjustEarningSchema.safeParse({ newMinutes: -1, reason: 'Süre uzadı' }).success).toBe(false);
  });

  it('ödendi için tarih ve açıklama zorunlu', () => {
    expect(payEarningSchema.safeParse({ paidAt: '2026-01-02', note: 'Havale' }).success).toBe(true);
    expect(payEarningSchema.safeParse({ paidAt: '2026-01-02' }).success).toBe(false);
    expect(payEarningSchema.safeParse({ note: 'Havale' }).success).toBe(false);
  });

  it('tarife kuruş cinsinden, sınırlı ve tam sayı', () => {
    expect(rateInputSchema.parse({ role: 'instructor', hourlyRateKurus: 15_000 })).toEqual({
      role: 'instructor',
      userId: null,
      trainingId: null,
      hourlyRateKurus: 15_000,
    });
    expect(rateInputSchema.safeParse({ role: 'instructor', userId: ID, hourlyRateKurus: 1 }).success).toBe(
      true,
    );
    for (const bad of [-1, 1.5, 1e12, '100']) {
      expect(
        rateInputSchema.safeParse({ role: 'instructor', hourlyRateKurus: bad }).success,
        String(bad),
      ).toBe(false);
    }
    expect(rateInputSchema.safeParse({ role: 'jury', hourlyRateKurus: 1 }).success).toBe(false);
  });

  it('oturum varsayılanları ve sınırları', () => {
    const parsed = attendanceSessionInputSchema.parse({
      title: 'Sabah',
      startsAt: '2026-03-01T10:00',
      endsAt: '2026-03-01T12:00',
    });
    expect(parsed).toMatchObject({ lateAfterMinutes: 10, qrRotationSeconds: 30 });
    const base = { title: 'Sabah', startsAt: '2026-03-01T10:00', endsAt: '2026-03-01T12:00' };
    expect(attendanceSessionInputSchema.safeParse({ ...base, qrRotationSeconds: 5 }).success).toBe(false);
    expect(attendanceSessionInputSchema.safeParse({ ...base, qrRotationSeconds: 500 }).success).toBe(false);
    expect(attendanceSessionInputSchema.safeParse({ ...base, lateAfterMinutes: -1 }).success).toBe(false);
  });

  it('elle yoklamada gerekçe isteğe bağlıdır ama verilirse yeterince uzun olmalı', () => {
    expect(manualAttendanceSchema.safeParse({ participantId: ID, status: 'present' }).success).toBe(true);
    expect(
      manualAttendanceSchema.safeParse({ participantId: ID, status: 'present', reason: '' }).success,
    ).toBe(true);
    expect(
      manualAttendanceSchema.safeParse({ participantId: ID, status: 'present', reason: 'abc' }).success,
    ).toBe(false);
    expect(manualAttendanceSchema.safeParse({ participantId: ID, status: 'bilinmiyor' }).success).toBe(false);
  });
});
