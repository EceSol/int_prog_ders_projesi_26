import { CONSENT } from '@gamejam/shared';
import { describe, expect, it } from 'vitest';
import {
  type ApplicationWindow,
  checkAnswers,
  completenessProblems,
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
