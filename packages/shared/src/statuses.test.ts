import { describe, expect, it } from 'vitest';
import {
  APPLICATION_STATUSES,
  APPLICATION_TRANSITIONS,
  type ApplicationStatus,
  canTransition,
} from './statuses.js';

describe('başvuru durum makinesi', () => {
  it('taslaktan katılımcılığa giden ana yol açıktır', () => {
    const path: ApplicationStatus[] = [
      'draft',
      'submitted',
      'verified',
      'in_review',
      'selected',
      'invited',
      'confirmed',
    ];
    for (let i = 1; i < path.length; i++) expect(canTransition(path[i - 1]!, path[i]!), path[i]).toBe(true);
  });

  it('öğrenci durumu doğrulanmadan değerlendirmeye, davet edilmeden onaya geçilemez', () => {
    expect(canTransition('submitted', 'in_review')).toBe(false);
    expect(canTransition('selected', 'confirmed')).toBe(false);
    expect(canTransition('waitlisted', 'confirmed')).toBe(false);
  });

  it('son durumlardan çıkış yoktur', () => {
    const final = ['ineligible', 'declined', 'quota_filled', 'withdrawn', 'left', 'cancelled'] as const;
    for (const status of final) expect(APPLICATION_TRANSITIONS[status], status).toEqual([]);
  });

  it('ret yalnızca geri çekilebilir: açıklanmamış ret, asil ve yedekle aynı davranır', () => {
    expect(APPLICATION_TRANSITIONS.rejected).toEqual(['withdrawn']);
    expect(canTransition('rejected', 'selected')).toBe(false);
    expect(canTransition('rejected', 'invited')).toBe(false);
  });

  it('onaydan önce her açık durumdan geri çekilebilir, onaydan sonra çekilemez', () => {
    const open = [
      'draft',
      'submitted',
      'verified',
      'in_review',
      'selected',
      'waitlisted',
      'invited',
    ] as const;
    for (const status of open) expect(canTransition(status, 'withdrawn'), status).toBe(true);
    expect(canTransition('confirmed', 'withdrawn')).toBe(false);
  });

  it('taslak dışındaki her duruma ulaşan bir yol vardır', () => {
    const reachable = new Set(Object.values(APPLICATION_TRANSITIONS).flat());
    expect(APPLICATION_STATUSES.filter((status) => status !== 'draft' && !reachable.has(status))).toEqual([]);
  });
});
