import { describe, expect, it } from 'vitest';
import { setPasswordWithTokenSchema } from './account.js';
import { emailSchema, hexColorSchema, httpsUrlSchema, pageQuerySchema } from './common.js';
import { inviteStaffSchema, slugSchema } from './event.js';

describe('ortak doğrulama kuralları', () => {
  it('e-postayı küçük harfe çevirir, bozuk adresi reddeder', () => {
    expect(emailSchema.parse('  Ece@Ornek.TEST ')).toBe('ece@ornek.test');
    for (const bad of ['', 'ece', 'ece@', 'a b@ornek.test'])
      expect(emailSchema.safeParse(bad).success, bad).toBe(false);
  });

  it('bağlantıda yalnızca https kabul eder', () => {
    expect(httpsUrlSchema.safeParse('https://ornek.test/a').success).toBe(true);
    for (const bad of ['http://ornek.test', 'javascript:alert(1)', 'data:text/html,x', '//ornek.test']) {
      expect(httpsUrlSchema.safeParse(bad).success, bad).toBe(false);
    }
  });

  it('sayfa boyutu 100’ü geçemez', () => {
    expect(pageQuerySchema.parse({})).toEqual({ page: 1, pageSize: 20 });
    expect(pageQuerySchema.safeParse({ pageSize: '1000' }).success).toBe(false);
    expect(pageQuerySchema.safeParse({ page: '0' }).success).toBe(false);
  });

  it('renk değerine CSS kodu sızamaz', () => {
    expect(hexColorSchema.safeParse('#2DB6BC').success).toBe(true);
    for (const bad of ['red', '#fff', '#2DB6BC;background:url(x)'])
      expect(hexColorSchema.safeParse(bad).success).toBe(false);
  });

  it('adres kısa adında yalnızca küçük harf, rakam ve tire olur', () => {
    expect(slugSchema.safeParse('game-jam-2026').success).toBe(true);
    for (const bad of ['Game-Jam', 'çılgın-jam', '-jam', 'jam--2026', '../etc'])
      expect(slugSchema.safeParse(bad).success).toBe(false);
  });

  it('parola 12 karakterden kısa olamaz, katılımcı rolü davetle verilemez', () => {
    const token = 'a'.repeat(43);
    expect(setPasswordWithTokenSchema.safeParse({ token, password: '12345678901' }).success).toBe(false);
    expect(setPasswordWithTokenSchema.safeParse({ token, password: '123456789012' }).success).toBe(true);
    const person = { email: 'a@ornek.test', name: 'Ad Soyad' };
    expect(inviteStaffSchema.safeParse({ ...person, role: 'participant' }).success).toBe(false);
    expect(inviteStaffSchema.safeParse({ ...person, role: 'jury' }).success).toBe(true);
  });
});
