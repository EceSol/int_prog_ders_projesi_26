import { describe, expect, it } from 'vitest';
import {
  applicationDraftSchema,
  applicationsQuerySchema,
  createFormVersionSchema,
  documentRequestSchema,
  markIneligibleSchema,
  normalizeStudentNo,
  submitApplicationSchema,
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

  it('not ortalaması sayıya çevrilmeden önce metin olarak denetlenir', () => {
    // Number() bu yazılışları sessizce sayıya çevirirdi.
    for (const bad of ['0x3', '3.150', '3,100', '1e0', '.5', '3.', '3 5', '+3'])
      expect(applicationDraftSchema.safeParse({ gpa: bad }).success, bad).toBe(false);
    for (const [text, value] of [
      ['3', 3],
      ['3,5', 3.5],
      ['3.5', 3.5],
      [' 2,85 ', 2.85],
      ['4', 4],
      ['0', 0],
    ] as const)
      expect(applicationDraftSchema.parse({ gpa: text }).gpa, text).toBe(value);
    expect(applicationDraftSchema.parse({ gpa: 3.15 }).gpa).toBe(3.15);
  });

  it('GitHub profil bağlantısındaki sorgu ve parça atılır, ikinci yol parçası kabul edilmez', () => {
    const parse = (githubUsername: string) => applicationDraftSchema.safeParse({ githubUsername });
    for (const link of [
      'https://github.com/ece-sol?tab=repositories',
      'https://github.com/ece-sol/?tab=repositories',
      'https://www.github.com/ece-sol#readme',
      'HTTPS://GitHub.com/ece-sol/',
    ])
      expect(parse(link).data?.githubUsername, link).toBe('ece-sol');
    expect(parse('https://github.com/ece-sol/oyun-projesi').success).toBe(false);
    expect(parse('https://github.com/?tab=repositories').success).toBe(false);
    expect(parse('https://github.com/-ece').success).toBe(false);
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

  it('teknoloji sınırı tekrarlar atıldıktan sonra uygulanır; büyük-küçük harf ASCII için de aynıdır', () => {
    const twenty = Array.from({ length: 20 }, (_, index) => `Teknoloji${index}`);
    expect(
      applicationDraftSchema.parse({ technologies: [...twenty, 'teknoloji0'].join(', ') }).technologies,
    ).toEqual(twenty);
    expect(applicationDraftSchema.safeParse({ technologies: [...twenty, 'Yirmibir'] }).success).toBe(false);
    // Türkçe küçültmede "I" harfi "ı" olurdu ve GIT ile Git ayrı kalırdı; görünen yazım ilkinki kalır.
    expect(
      applicationDraftSchema.parse({ technologies: 'GIT, Git, git, UNITY, Unity, Blender' }).technologies,
    ).toEqual(['GIT', 'UNITY', 'Blender']);
    // Türkçe harfler de: HAYIR ile Hayır, İZMİR ile izmir aynı sayılır.
    expect(applicationDraftSchema.parse({ technologies: 'HAYIR, Hayır, İZMİR, izmir' }).technologies).toEqual(
      ['HAYIR', 'İZMİR'],
    );
    // Atılan "KIR" yazımı ayrı bir değer olan "Kır"ı düşürmez.
    expect(applicationDraftSchema.parse({ technologies: 'Kir, KIR, Kır' }).technologies).toEqual([
      'Kir',
      'Kır',
    ]);
    expect(applicationDraftSchema.parse({ technologies: 'İstanbul, istanbul' }).technologies).toEqual([
      'İstanbul',
    ]);
  });

  it('formdaki ek soru gönderilirken ekranda görülen form sürümü de taşınır', () => {
    const id = crypto.randomUUID();
    expect(applicationDraftSchema.parse({ formVersionId: id }).formVersionId).toBe(id);
    expect(applicationDraftSchema.parse({ formVersionId: null }).formVersionId).toBeNull();
    expect('formVersionId' in applicationDraftSchema.parse({})).toBe(false);
    expect(applicationDraftSchema.safeParse({ formVersionId: 'surum' }).success).toBe(false);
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

describe('organizatör kararı ve gönderme', () => {
  const ids = () => ({ fileId: crypto.randomUUID(), revision: '2026-12-11T10:00:00.000Z' });

  it('doğrulama, incelenen dosyanın kimliğini ve başvurunun incelenen sürümünü ister', () => {
    expect(verifyApplicationSchema.safeParse(ids()).success).toBe(true);
    expect(verifyApplicationSchema.safeParse({}).success).toBe(false);
    expect(verifyApplicationSchema.safeParse({ revision: ids().revision }).success).toBe(false);
    expect(verifyApplicationSchema.safeParse({ fileId: ids().fileId }).success).toBe(false);
    expect(verifyApplicationSchema.safeParse({ ...ids(), fileId: 'dosya' }).success).toBe(false);
    expect(verifyApplicationSchema.safeParse({ ...ids(), revision: '' }).success).toBe(false);
  });

  it('uygun değil kararı da aynı iki değeri taşır ve gerekçe ister', () => {
    expect(markIneligibleSchema.safeParse({ ...ids(), reason: 'Öğrenci değil' }).success).toBe(true);
    expect(markIneligibleSchema.safeParse({ reason: 'Öğrenci değil' }).success).toBe(false);
    expect(markIneligibleSchema.safeParse({ ...ids(), reason: 'kısa' }).success).toBe(false);
  });

  it('gönderme ekranda görülen form sürümünü ister; etkin sürüm yoksa null gönderilir', () => {
    expect(submitApplicationSchema.safeParse({ formVersionId: crypto.randomUUID() }).success).toBe(true);
    expect(submitApplicationSchema.safeParse({ formVersionId: null }).success).toBe(true);
    expect(submitApplicationSchema.safeParse({}).success).toBe(false);
    expect(submitApplicationSchema.safeParse({ formVersionId: 'surum' }).success).toBe(false);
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
    // ASCII büyük harf de aynı sayılır (Türkçe küçültmede "I" harfi "ı" olurdu).
    expect(
      createFormVersionSchema.safeParse({ fields: [{ ...field, options: ['Unity', 'UNITY'] }] }).success,
    ).toBe(false);
    // Türkçe harfler: HAYIR ile Hayır aynı, Kır ile Kir farklı seçenektir.
    expect(
      createFormVersionSchema.safeParse({ fields: [{ ...field, options: ['HAYIR', 'Hayır'] }] }).success,
    ).toBe(false);
    expect(
      createFormVersionSchema.safeParse({ fields: [{ ...field, options: ['Işık IDE', 'ışık ide'] }] })
        .success,
    ).toBe(false);
    expect(
      createFormVersionSchema.safeParse({
        fields: [{ ...field, options: ['I\u0307stanbul AIR', 'istanbul air'] }],
      }).success,
    ).toBe(false);
    expect(
      createFormVersionSchema.safeParse({ fields: [{ ...field, options: ['Kır', 'Kir'] }] }).success,
    ).toBe(true);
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
