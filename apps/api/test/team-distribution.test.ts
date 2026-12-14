import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  assessRoster,
  planTeams,
  type RosterEntry,
  rosterHash,
  type TeamRules,
} from '../src/modules/teams/distribution.js';

const roster = (programmers: number, designers: number): RosterEntry[] => [
  ...Array.from({ length: programmers }, () => ({
    participantId: randomUUID(),
    category: 'programmer' as const,
  })),
  ...Array.from({ length: designers }, () => ({
    participantId: randomUUID(),
    category: 'designer' as const,
  })),
];

const RULES: TeamRules = { teamCount: 8, programmersPerTeam: 2, designersPerTeam: 1 };

function countsOf(entries: RosterEntry[], team: { participantIds: string[] }) {
  const category = new Map(entries.map((entry) => [entry.participantId, entry.category]));
  const ids = team.participantIds.map((id) => category.get(id));
  return {
    programmers: ids.filter((value) => value === 'programmer').length,
    designers: ids.filter((value) => value === 'designer').length,
  };
}

describe('uygulanabilirlik hesabı', () => {
  it('kadro kurala uyuyorsa uygulanabilir, nedenler boş', () => {
    const result = assessRoster(roster(16, 8), RULES);
    expect(result).toMatchObject({
      feasible: true,
      problems: [],
      programmers: 16,
      designers: 8,
      requiredProgrammers: 16,
      requiredDesigners: 8,
    });
  });

  it('yetersiz tasarımcıda neden, gereken ve olan sayıyla yazılır', () => {
    const result = assessRoster(roster(16, 6), RULES);
    expect(result.feasible).toBe(false);
    expect(result.problems).toEqual([
      'Tasarımcı yetersiz: 8 takım × 1 = 8 tasarımcı gerekiyor, 6 var (2 eksik).',
    ]);
  });

  it('iki kategori de eksikse ikisi de söylenir; boş kadro ayrı bir nedendir', () => {
    expect(assessRoster(roster(10, 3), RULES).problems).toHaveLength(2);
    expect(assessRoster([], RULES)).toMatchObject({
      feasible: false,
      problems: ['Kadroda aktif katılımcı yok.'],
    });
  });

  it('kuraldan fazla kişi sorun değildir', () => {
    expect(assessRoster(roster(20, 11), RULES).feasible).toBe(true);
  });
});

describe('dağılım', () => {
  it('her katılımcı tam bir takımda, her takım kuralın altına düşmez', () => {
    const entries = roster(16, 8);
    const plan = planTeams(entries, RULES, 'tohum-1');
    expect(plan.map((team) => team.number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    const all = plan.flatMap((team) => team.participantIds);
    expect(all).toHaveLength(entries.length);
    expect(new Set(all)).toEqual(new Set(entries.map((entry) => entry.participantId)));
    for (const team of plan) expect(countsOf(entries, team)).toEqual({ programmers: 2, designers: 1 });
  });

  it('fazlalık takımlara eşit dağıtılır: her kategoride ve toplamda en çok bir kişi fark eder', () => {
    for (const [programmers, designers] of [
      [17, 9],
      [21, 8],
      [23, 15],
      [16, 12],
    ] as const) {
      const entries = roster(programmers, designers);
      const plan = planTeams(entries, RULES, `fazla-${programmers}-${designers}`);
      expect(plan.flatMap((team) => team.participantIds)).toHaveLength(entries.length);
      const counts = plan.map((team) => countsOf(entries, team));
      for (const key of ['programmers', 'designers'] as const) {
        const values = counts.map((count) => count[key]);
        expect(
          Math.max(...values) - Math.min(...values),
          `${programmers}+${designers} ${key}`,
        ).toBeLessThanOrEqual(1);
        expect(Math.min(...values)).toBeGreaterThanOrEqual(key === 'programmers' ? 2 : 1);
      }
      const sizes = plan.map((team) => team.participantIds.length);
      expect(Math.max(...sizes) - Math.min(...sizes)).toBeLessThanOrEqual(1);
    }
  });

  it('aynı tohum ve aynı kadro aynı sonucu verir; kadronun sırası etkilemez', () => {
    const entries = roster(16, 8);
    const first = planTeams(entries, RULES, 'sabit-tohum');
    expect(planTeams(entries, RULES, 'sabit-tohum')).toEqual(first);
    expect(planTeams([...entries].reverse(), RULES, 'sabit-tohum')).toEqual(first);
    expect(planTeams(entries, RULES, 'baska-tohum')).not.toEqual(first);
  });

  it('sadece tasarımcı ya da sadece programcı isteyen kural da çalışır', () => {
    const designersOnly: TeamRules = { teamCount: 3, programmersPerTeam: 0, designersPerTeam: 2 };
    const entries = roster(0, 6);
    for (const team of planTeams(entries, designersOnly, 's')) expect(team.participantIds).toHaveLength(2);
  });

  it('kadro yetersizse üretilmez, hata fırlatır', () => {
    expect(() => planTeams(roster(16, 6), RULES, 'tohum')).toThrow(/Tasarımcı yetersiz/);
  });
});

describe('kadro özeti', () => {
  it('sıradan etkilenmez, kişi ya da kategori değişince değişir', () => {
    const entries = roster(4, 2);
    expect(rosterHash([...entries].reverse())).toBe(rosterHash(entries));
    expect(rosterHash(entries.slice(1))).not.toBe(rosterHash(entries));
    const swapped = entries.map((entry, index) =>
      index === 0 ? { ...entry, category: 'designer' as const } : entry,
    );
    expect(rosterHash(swapped)).not.toBe(rosterHash(entries));
  });
});
