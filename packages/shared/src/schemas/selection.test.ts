import { describe, expect, it } from 'vitest';
import { reasonSchema } from './common.js';
import {
  activateCriteriaSetSchema,
  createSelectionListSchema,
  criterionInputSchema,
  evaluationDraftSchema,
  finalizeListSchema,
  moveEntrySchema,
  recuseSchema,
  replaceCriteriaSchema,
} from './selection.js';

const criterion = (name: string, extra: Record<string, unknown> = {}) => ({
  name,
  description: '',
  minScore: 0,
  maxScore: 10,
  weight: 50,
  ...extra,
});

const ID = 'ABCDEF01-2345-4678-89AB-CDEF01234567';
const OTHER_ID = '11111111-1111-4111-8111-111111111111';

describe('seçim ölçütü şemaları', () => {
  it('aynı görünen ama farklı yazılmış ad (NFC ve NFD) iki ayrı ölçüt sayılmaz', () => {
    const precomposed = 'İş birliği';
    const decomposed = 'İş birligi'.replace('birligi', 'birliği').normalize('NFD');
    expect(precomposed).not.toBe(decomposed);
    expect(precomposed.normalize('NFC')).toBe(decomposed.normalize('NFC'));

    const result = replaceCriteriaSchema.safeParse({
      criteria: [criterion(precomposed), criterion(decomposed)],
    });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(['criteria', 1, 'name']);
  });

  it('ad kayıttan önce NFC biçimine çevrilir ve Türkçe büyük/küçük harf farkı yok sayılır', () => {
    const parsed = criterionInputSchema.parse(criterion('  İş'.normalize('NFD')));
    expect(parsed.name).toBe('İş');
    const twins = replaceCriteriaSchema.safeParse({ criteria: [criterion('IŞIK'), criterion('ışık')] });
    expect(twins.success).toBe(false);
    expect(
      replaceCriteriaSchema.safeParse({ criteria: [criterion('Işık'), criterion('İşik')] }).success,
    ).toBe(true);
  });

  it('ölçüt adında ve açıklamasında NUL karakteri alan hatası verir', () => {
    for (const field of ['name', 'description'] as const) {
      const result = criterionInputSchema.safeParse(criterion('Teknik', { [field]: 'ab\u0000cd' }));
      expect(result.success, field).toBe(false);
      expect(result.error?.issues[0]?.path, field).toEqual([field]);
    }
  });
});

describe('puan taslağı şeması', () => {
  it('büyük harfli ölçüt kimliği küçük harfe çevrilir', () => {
    const parsed = evaluationDraftSchema.parse({ scores: { [ID]: 7 }, privateNote: ' not ' });
    expect(parsed.scores).toEqual({ [ID.toLowerCase()]: 7 });
    expect(parsed.privateNote).toBe('not');
  });

  it('küçültünce aynı kimliğe düşen iki anahtar reddedilir', () => {
    const result = evaluationDraftSchema.safeParse({ scores: { [ID]: 7, [ID.toLowerCase()]: 8 } });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toContain('iki puan');
    expect(evaluationDraftSchema.safeParse({ scores: { [ID]: 7, [OTHER_ID]: 8 } }).success).toBe(true);
  });

  it('geçersiz kimlik ve notta NUL karakteri reddedilir', () => {
    expect(evaluationDraftSchema.safeParse({ scores: { 'bozuk-kimlik': 1 } }).success).toBe(false);
    const note = evaluationDraftSchema.safeParse({ scores: {}, privateNote: 'a\u0000b' });
    expect(note.success).toBe(false);
    expect(note.error?.issues[0]?.path).toEqual(['privateNote']);
  });
});

describe('seçim gerekçeleri', () => {
  it('gerekçede NUL karakteri her işlemde reddedilir', () => {
    const bad = 'geçerli ama\u0000bozuk';
    expect(reasonSchema.safeParse(bad).success).toBe(false);
    expect(recuseSchema.safeParse({ reason: bad }).success).toBe(false);
    expect(moveEntrySchema.safeParse({ outcome: 'selected', reason: bad }).success).toBe(false);
    expect(createSelectionListSchema.safeParse({ reason: bad }).success).toBe(false);
    expect(finalizeListSchema.safeParse({ force: true, reason: bad }).success).toBe(false);
    expect(recuseSchema.safeParse({ reason: 'tanıyorum' }).success).toBe(true);
  });
});

describe('ölçüt kümesi etkinleştirme şeması', () => {
  it('görülen sürüm bilgisi zorunlu', () => {
    expect(activateCriteriaSetSchema.safeParse({}).success).toBe(false);
    expect(activateCriteriaSetSchema.safeParse({ revision: '' }).success).toBe(false);
    expect(activateCriteriaSetSchema.safeParse({ revision: 'abc123' }).success).toBe(true);
  });
});

describe('createSelectionListSchema: görülen taslak', () => {
  it('alan yoksa, null ise ya da kimlik + sürüm varsa geçer', () => {
    expect(createSelectionListSchema.safeParse({}).success).toBe(true);
    expect(createSelectionListSchema.safeParse({ expectedDraft: null }).success).toBe(true);
    expect(
      createSelectionListSchema.safeParse({ expectedDraft: { id: OTHER_ID, revision: 'abc123' } }).success,
    ).toBe(true);
  });

  it('kimliği bozuk ya da sürümü boş/eksik olan taslak reddedilir', () => {
    for (const bad of [
      { id: 'kimlik-degil', revision: 'abc' },
      { id: OTHER_ID, revision: '' },
      { id: OTHER_ID },
      { revision: 'abc' },
    ]) {
      expect(createSelectionListSchema.safeParse({ expectedDraft: bad }).success, JSON.stringify(bad)).toBe(
        false,
      );
    }
  });
});
