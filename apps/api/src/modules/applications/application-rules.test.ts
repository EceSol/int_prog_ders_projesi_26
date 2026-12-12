import { CONSENT } from '@gamejam/shared';
import { describe, expect, it } from 'vitest';
import {
  type ApplicationWindow,
  carryOverAnswers,
  checkAnswers,
  completenessProblems,
  emailAllowed,
  type FormFieldRow,
  windowProblem,
  windowState,
} from './application-rules.js';

const field = (overrides: Partial<FormFieldRow> & Pick<FormFieldRow, 'key' | 'type'>): FormFieldRow => ({
  label: 'Soru',
  helpText: '',
  required: false,
  options: [],
  position: 0,
  ...overrides,
});

describe('ek soru yanıtları', () => {
  const form = [
    field({ key: 'motor', type: 'select', required: true, options: ['Unity', 'Godot'] }),
    field({ key: 'araclar', type: 'multi_select', options: ['Blender', 'Aseprite'] }),
    field({ key: 'yil', type: 'number' }),
    field({ key: 'site', type: 'url' }),
    field({ key: 'kural', type: 'checkbox', required: true }),
  ];

  it('geçerli yanıtlar biçimlenir, formda olmayan anahtar sessizce atılır', () => {
    const { values, problems } = checkAnswers(
      form,
      {
        motor: 'Godot',
        araclar: ['Blender', 'Blender'],
        yil: '3,5',
        site: ' https://ornek.test ',
        kural: true,
        eski: 'x',
      },
      'submit',
    );
    expect(problems).toEqual({});
    expect(values).toEqual({
      motor: 'Godot',
      araclar: ['Blender'],
      yil: 3.5,
      site: 'https://ornek.test',
      kural: true,
    });
  });

  it('taslakta zorunluluk aranmaz ama biçim yine denetlenir; gönderimde zorunlular yanıtlanmalı', () => {
    expect(checkAnswers(form, {}, 'draft').problems).toEqual({});
    expect(checkAnswers(form, { motor: 'Unreal' }, 'draft').problems).toHaveProperty(['extraAnswers.motor']);
    expect(Object.keys(checkAnswers(form, {}, 'submit').problems).sort()).toEqual([
      'extraAnswers.kural',
      'extraAnswers.motor',
    ]);
    // İşaretsiz zorunlu onay kutusu yanıtsız sayılır.
    expect(
      checkAnswers(form, { motor: 'Unity', kural: false }, 'submit').problems['extraAnswers.kural'],
    ).toEqual(['Devam etmek için işaretle']);
  });

  it('http bağlantısı, listede olmayan seçenek ve sayı olmayan değer reddedilir', () => {
    const { problems } = checkAnswers(
      form,
      { motor: 'Unity', kural: true, site: 'http://ornek.test', araclar: ['Maya'], yil: 'çok' },
      'submit',
    );
    expect(Object.keys(problems).sort()).toEqual([
      'extraAnswers.araclar',
      'extraAnswers.site',
      'extraAnswers.yil',
    ]);
  });
});

describe('boşluktan ibaret sayı yanıtı', () => {
  const number = (required: boolean) => [field({ key: 'yil', type: 'number', required })];

  it('yanıtsız sayılır: zorunluysa eksik bildirilir, isteğe bağlıysa kaydedilmez', () => {
    for (const blank of ['', ' ', '   ', '\t\n']) {
      expect(checkAnswers(number(true), { yil: blank }, 'submit').problems).toEqual({
        'extraAnswers.yil': ['Bu soruyu yanıtla'],
      });
      expect(checkAnswers(number(false), { yil: blank }, 'submit')).toEqual({ values: {}, problems: {} });
    }
  });

  it('açıkça yazılmış sıfır geçerli bir yanıttır', () => {
    for (const zero of ['0', ' 0 ', 0, '0,0'])
      expect(checkAnswers(number(true), { yil: zero }, 'submit'), String(zero)).toEqual({
        values: { yil: 0 },
        problems: {},
      });
  });
});

describe('e-posta alan adı kuralı', () => {
  it('liste boşsa kısıtlama yoktur; doluysa adresin alan adı listede olmalıdır', () => {
    expect(emailAllowed([], 'aday@herhangi.test')).toBe(true);
    expect(emailAllowed(['ogr.ornek.test'], 'aday@ogr.ornek.test')).toBe(true);
    expect(emailAllowed(['ogr.ornek.test'], 'aday@baska.test')).toBe(false);
    // Alt alan adı ve benzer son ek aynı sayılmaz.
    expect(emailAllowed(['ornek.test'], 'aday@ogr.ornek.test')).toBe(false);
    expect(emailAllowed(['ornek.test'], 'aday@sahte-ornek.test')).toBe(false);
  });
});

describe('form sürümü değişince taslak yanıtları', () => {
  const v1 = [
    field({ key: 'motor', type: 'select', label: 'Hangi motor?', options: ['Unity', 'Godot'] }),
    field({ key: 'not_alani', type: 'short_text', label: 'Not' }),
    field({ key: 'silinen', type: 'short_text', label: 'Silinecek' }),
  ];
  const answers = { motor: 'Unity', not_alani: 'Merhaba', silinen: 'x' };

  it('aynı kalan sorunun yanıtı taşınır, silinen sorununki düşer', () => {
    const v2 = [
      field({
        key: 'motor',
        type: 'select',
        label: 'Hangi motor?',
        options: ['Unity', 'Godot'],
        required: true,
      }),
      field({ key: 'not_alani', type: 'short_text', label: 'Not' }),
      field({ key: 'yeni', type: 'short_text', label: 'Yeni' }),
    ];
    expect(carryOverAnswers(answers, v1, v2)).toEqual({ motor: 'Unity', not_alani: 'Merhaba' });
  });

  it('aynı anahtarı başka bir soru için kullanan sürüme eski yanıt yazılmaz', () => {
    const v2 = [
      field({ key: 'motor', type: 'select', label: 'Hangi motor?', options: ['Unreal', 'Godot'] }),
      field({ key: 'not_alani', type: 'long_text', label: 'Not' }),
      field({ key: 'silinen', type: 'short_text', label: 'Başka bir şey sor' }),
    ];
    expect(carryOverAnswers(answers, v1, v2)).toEqual({});
  });
});

describe('başvuru penceresi', () => {
  const at = (iso: string) => new Date(iso);
  const window: ApplicationWindow = {
    startsAt: at('2026-03-01T09:00:00Z'),
    endsAt: at('2026-03-10T20:59:00Z'),
    now: at('2026-03-05T12:00:00Z'),
  };

  it('durum ve hata, verilen ana göre belirlenir; son anın kendisi geçerlidir', () => {
    expect(windowState(window)).toBe('open');
    expect(windowState({ ...window, now: at('2026-03-11T00:00:00Z') })).toBe('closed');
    expect(windowState({ ...window, now: at('2026-02-01T00:00:00Z') })).toBe('not_open');
    expect(windowState({ ...window, endsAt: null })).toBe('unset');
    expect(windowProblem(window)).toBeUndefined();
    expect(windowProblem(window, window.endsAt!)).toBeUndefined();
    expect(windowProblem(window, new Date(window.endsAt!.getTime() + 1))?.code).toBe('DEADLINE_PASSED');
    expect(windowProblem(window, at('2026-02-01T00:00:00Z'))?.code).toBe('INVALID_STATE');
  });
});

describe('gönderime hazır mı', () => {
  const complete = {
    category: 'programmer',
    fullName: 'Ece Örnek',
    studentNo: '202313709056',
    phone: '05551234567',
    facultyId: 'f',
    departmentId: 'd',
    classYear: 3,
    gpa: 3.1,
    transcriptFileId: 'dosya',
    consentVersion: CONSENT.version,
    consentAt: new Date(),
    extraAnswers: {},
  };

  it('eksiksiz başvuruda sorun yoktur; her eksik kendi anahtarıyla bildirilir', () => {
    const transcript = { status: 'quarantined', deletedAt: null };
    expect(completenessProblems({ application: complete, transcript, form: [] })).toEqual({});
    const problems = completenessProblems({
      application: {
        ...complete,
        gpa: null,
        phone: null,
        consentVersion: 'kvkk-eski',
        transcriptFileId: null,
      },
      transcript: undefined,
      form: [],
    });
    expect(Object.keys(problems).sort()).toEqual(['consentVersion', 'gpa', 'phone', 'transcript']);
  });

  it('zararlı bulunmuş ya da silinmiş transkriptle gönderilemez', () => {
    for (const transcript of [
      { status: 'rejected', deletedAt: null },
      { status: 'clean', deletedAt: new Date() },
      undefined,
    ]) {
      expect(completenessProblems({ application: complete, transcript, form: [] })).toHaveProperty(
        'transcript',
      );
    }
  });
});
