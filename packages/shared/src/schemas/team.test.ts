import { describe, expect, it } from 'vitest';
import {
  creativeInputTypeSchema,
  creativeValueProblem,
  githubRepositoryUrlSchema,
  moveTeamMemberSchema,
  normalizeCreativeValue,
  updateTeamSchema,
} from './team.js';

const ID = '3f2b8c1e-5a4d-4e6f-9b7a-1c2d3e4f5a6b';

describe('yaratıcı girdi değerleri', () => {
  it('boş kutu hata değildir, renk #RRGGBB olmalıdır', () => {
    expect(creativeValueProblem('color', '   ', 7)).toBeUndefined();
    expect(creativeValueProblem('color', '#a1B2c3', 7)).toBeUndefined();
    for (const bad of ['kırmızı', '#12345', '#GGGGGG', 'a1b2c3', '#a1b2c3d'])
      expect(creativeValueProblem('color', bad, 7), bad).toBeDefined();
  });

  it('uzunluk karakter olarak sayılır, bayt olarak değil', () => {
    expect(creativeValueProblem('concept', 'ğüşiöç', 6)).toBeUndefined();
    expect(creativeValueProblem('concept', 'ğüşiöçı', 6)).toContain('En fazla 6');
    expect(creativeValueProblem('sentence', '😀'.repeat(5), 5)).toBeUndefined();
  });

  it('kaydedilecek değer kırpılır, renk büyük harfe çevrilir', () => {
    expect(normalizeCreativeValue('color', ' #a1b2c3 ')).toBe('#A1B2C3');
    expect(normalizeCreativeValue('concept', '  su  ')).toBe('su');
  });

  it('tür tanımında sayı 1–10, uzunluk isteğe bağlıdır', () => {
    expect(creativeInputTypeSchema.safeParse({ kind: 'concept', label: 'Kavram', count: '2' }).success).toBe(
      true,
    );
    for (const count of [0, 11, '1.5', ''])
      expect(
        creativeInputTypeSchema.safeParse({ kind: 'concept', label: 'Kavram', count }).success,
        String(count),
      ).toBe(false);
    expect(creativeInputTypeSchema.safeParse({ kind: 'sayi', label: 'Kavram', count: 1 }).success).toBe(
      false,
    );
  });
});

describe('takım profili', () => {
  it('depo bağlantısı yalnızca https://github.com/kullanici/depo olabilir ve düzeltilir', () => {
    expect(githubRepositoryUrlSchema.parse('https://github.com/ece/oyun.git/')).toBe(
      'https://github.com/ece/oyun',
    );
    expect(githubRepositoryUrlSchema.parse('https://www.github.com/Ece/Oyun')).toBe(
      'https://github.com/Ece/Oyun',
    );
    for (const bad of [
      'http://github.com/a/b',
      'https://gitlab.com/a/b',
      'https://github.com/a',
      'https://github.com/a/b/issues',
      'https://github.com/a/b?x=1',
      'https://github.com/a/b#c',
      'https://github.com@evil.test/a/b',
      'javascript:alert(1)',
    ])
      expect(githubRepositoryUrlSchema.safeParse(bad).success, bad).toBe(false);
  });

  it('boş bağlantı kaldırmak demektir; boş istek reddedilir', () => {
    expect(updateTeamSchema.parse({ repositoryUrl: '' })).toEqual({ repositoryUrl: null });
    expect(updateTeamSchema.safeParse({}).success).toBe(false);
    expect(updateTeamSchema.safeParse({ name: 'x' }).success).toBe(false);
    expect(updateTeamSchema.safeParse({ bio: 'a'.repeat(501) }).success).toBe(false);
  });

  it('taşımada gerekçe zorunludur; kuralı bozmayı onaylamak varsayılan olarak kapalıdır', () => {
    expect(
      moveTeamMemberSchema.parse({ participantId: ID, toTeamId: ID, reason: 'Dengeyi düzeltmek' }),
    ).toMatchObject({
      acknowledgeRuleBreak: false,
    });
    for (const reason of [undefined, '', '    ', 'kısa'])
      expect(
        moveTeamMemberSchema.safeParse({ participantId: ID, toTeamId: ID, reason }).success,
        String(reason),
      ).toBe(false);
  });
});
