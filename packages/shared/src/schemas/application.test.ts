import { describe, expect, it } from 'vitest';
import {
  applicationDraftSchema,
  applicationsQuerySchema,
  createFormVersionSchema,
  documentRequestSchema,
  normalizeStudentNo,
  verifyApplicationSchema,
} from './application.js';

describe('başvuru alanları', () => {
  it('öğrenci numarasından boşluk ve tire atılır, harfler büyütülür', () => {
    expect(normalizeStudentNo(' 2023-1370 9056 ')).toBe('202313709056');
    expect(applicationDraftSchema.parse({ studentNo: '20 23-13709056' }).studentNo).toBe('202313709056');
    expect(applicationDraftSchema.safeParse({ studentNo: '12' }).success).toBe(false);
    expect(applicationDraftSchema.safeParse({ studentNo: '12/34*56' }).success).toBe(false);
  });

  it('boş alan "değer yok" olur, hiç gönderilmeyen alan yerinde kalır', () => {
    const parsed = applicationDraftSchema.parse({ fullName: '  ', gpa: '' });
    expect(parsed.fullName).toBeNull();
    expect(parsed.gpa).toBeNull();
    expect('phone' in parsed).toBe(false);
  });

  it('not ortalamasında virgül kabul edilir, 4’ü aşan ve üç ondalıklı değer reddedilir', () => {
    expect(applicationDraftSchema.parse({ gpa: '2,85' }).gpa).toBe(2.85);
    expect(applicationDraftSchema.parse({ gpa: '3.15' }).gpa).toBe(3.15);
    for (const bad of ['4,5', '-1', '3,141', 'iyi'])
      expect(applicationDraftSchema.safeParse({ gpa: bad }).success, bad).toBe(false);
  });

  it('telefon biçimi temizlenir, GitHub bağlantısından kullanıcı adı ayıklanır', () => {
    expect(applicationDraftSchema.parse({ phone: '0555 123 45 67' }).phone).toBe('05551234567');
    expect(applicationDraftSchema.parse({ phone: '+90 (555) 123-45-67' }).phone).toBe('+905551234567');
    expect(applicationDraftSchema.safeParse({ phone: '123' }).success).toBe(false);
    expect(
      applicationDraftSchema.parse({ githubUsername: 'https://github.com/ece-sol/' }).githubUsername,
    ).toBe('ece-sol');
    expect(applicationDraftSchema.parse({ githubUsername: '@ece-sol' }).githubUsername).toBe('ece-sol');
    expect(applicationDraftSchema.safeParse({ githubUsername: 'ece sol' }).success).toBe(false);
  });

  it('teknoloji listesi virgülle ayrılır, tekrarlar teke iner, bağlantı yalnızca https olur', () => {
    expect(applicationDraftSchema.parse({ technologies: 'Unity, C#, unity;\nBlender' }).technologies).toEqual(
      ['Unity', 'C#', 'Blender'],
    );
    expect(applicationDraftSchema.safeParse({ portfolioUrl: 'http://ornek.test' }).success).toBe(false);
    expect(applicationDraftSchema.safeParse({ portfolioUrl: ' https://ornek.test/ece ' }).success).toBe(true);
  });

  it('sınıf 0 (hazırlık) ile 6 arasındadır', () => {
    expect(applicationDraftSchema.parse({ classYear: '0' }).classYear).toBe(0);
    expect(applicationDraftSchema.safeParse({ classYear: '7' }).success).toBe(false);
  });
});

describe('organizatör girdileri', () => {
  it('liste süzgeci boşsa yok sayılır, bilinmeyen durum reddedilir', () => {
    expect(applicationsQuerySchema.parse({ status: '', category: '', search: '' })).toMatchObject({
      page: 1,
      pageSize: 20,
    });
    expect(applicationsQuerySchema.safeParse({ status: 'beklemede' }).success).toBe(false);
  });

  it('belge talebi gerekçe ister ve süresi 1 saat ile 7 gün arasındadır', () => {
    expect(documentRequestSchema.safeParse({ reason: 'Okunmuyor', hours: '48' }).success).toBe(true);
    expect(documentRequestSchema.safeParse({ reason: 'kısa', hours: 48 }).success).toBe(false);
    expect(documentRequestSchema.safeParse({ reason: 'Okunmuyor', hours: 200 }).success).toBe(false);
  });
});

describe('doğrulama', () => {
  it('incelenen dosyanın kimliği isteğe bağlıdır ama verilirse geçerli bir kimlik olmalıdır', () => {
    expect(verifyApplicationSchema.safeParse({}).success).toBe(true);
    expect(verifyApplicationSchema.safeParse({ fileId: crypto.randomUUID() }).success).toBe(true);
    expect(verifyApplicationSchema.safeParse({ fileId: 'dosya' }).success).toBe(false);
  });
});

describe('form sürümü', () => {
  const field = { key: 'oyun_motoru', label: 'Hangi oyun motorunu kullanırsın?', type: 'select' as const };

  it('seçmeli soru en az iki seçenek ister, seçmesiz soruda seçenek olmaz', () => {
    expect(createFormVersionSchema.safeParse({ fields: [{ ...field, options: ['Unity'] }] }).success).toBe(
      false,
    );
    expect(
      createFormVersionSchema.safeParse({ fields: [{ ...field, options: ['Unity', 'Godot'] }] }).success,
    ).toBe(true);
    expect(
      createFormVersionSchema.safeParse({ fields: [{ ...field, type: 'short_text', options: ['a', 'b'] }] })
        .success,
    ).toBe(false);
    expect(
      createFormVersionSchema.safeParse({ fields: [{ ...field, options: ['Unity', 'unity'] }] }).success,
    ).toBe(false);
  });

  it('aynı anahtar iki soruda kullanılamaz, anahtar güvenli karakterlerden oluşur', () => {
    const options = ['A', 'B'];
    const twice = createFormVersionSchema.safeParse({
      fields: [
        { ...field, options },
        { ...field, options },
      ],
    });
    expect(twice.success).toBe(false);
    expect(twice.error?.issues[0]?.path).toEqual(['fields', 1, 'key']);
    for (const key of ['Oyun', '1oyun', 'oyun motoru', '__proto__'])
      expect(createFormVersionSchema.safeParse({ fields: [{ ...field, key, options }] }).success, key).toBe(
        false,
      );
  });
});
