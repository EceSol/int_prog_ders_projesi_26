import { CATEGORY_LABELS, type Category } from '@gamejam/shared';
import { createHash } from 'node:crypto';

/**
 * Takım dağıtımı (yönerge §10). Hiçbir veritabanı bilgisi yok: kadro ve kurallar verilir, sonuç hesaplanır.
 * Bu yüzden aynı tohum + aynı kadro + aynı kurallar her zaman aynı sonucu verir ve ayrıca test edilebilir.
 */

export interface RosterEntry {
  participantId: string;
  category: Category;
}

export interface TeamRules {
  teamCount: number;
  programmersPerTeam: number;
  designersPerTeam: number;
}

export interface PlannedTeam {
  number: number;
  participantIds: string[];
}

export interface Assessment {
  feasible: boolean;
  /** Uygulanamıyorsa nedenleri, kullanıcıya gösterilecek cümleler halinde. */
  problems: string[];
  programmers: number;
  designers: number;
  requiredProgrammers: number;
  requiredDesigners: number;
}

/** Kadronun özeti: aynı kişiler aynı kategorilerle varsa aynıdır, sıradan etkilenmez. */
export function rosterHash(roster: readonly RosterEntry[]): string {
  const lines = roster.map((entry) => `${entry.participantId}:${entry.category}`).sort();
  return createHash('sha256').update(lines.join('\n')).digest('hex');
}

/**
 * Uygulanabilirlik hesabı: kadro kurala uyuyor mu? Hesap önce yapılır, uymuyorsa hiçbir şey üretilmez ve yazılmaz.
 * Kadro kuraldan fazlaysa sorun değildir: fazlalık takımlara eşit dağıtılır. Eksik olan tek bir kişi bile
 * bir takımı kuraldan eksik bırakacağı için kadro yetersizdir.
 */
export function assessRoster(roster: readonly RosterEntry[], rules: TeamRules): Assessment {
  const programmers = roster.filter((entry) => entry.category === 'programmer').length;
  const designers = roster.length - programmers;
  const requiredProgrammers = rules.teamCount * rules.programmersPerTeam;
  const requiredDesigners = rules.teamCount * rules.designersPerTeam;
  const problems: string[] = [];
  if (roster.length === 0) problems.push('Kadroda aktif katılımcı yok.');
  else {
    const shortage = (category: Category, have: number, perTeam: number, required: number) => {
      if (have >= required) return;
      problems.push(
        `${CATEGORY_LABELS[category]} yetersiz: ${rules.teamCount} takım × ${perTeam} = ${required} ` +
          `${CATEGORY_LABELS[category].toLowerCase()} gerekiyor, ${have} var (${required - have} eksik).`,
      );
    };
    shortage('programmer', programmers, rules.programmersPerTeam, requiredProgrammers);
    shortage('designer', designers, rules.designersPerTeam, requiredDesigners);
  }
  return {
    feasible: problems.length === 0,
    problems,
    programmers,
    designers,
    requiredProgrammers,
    requiredDesigners,
  };
}

/** Tohumdan sayı üreten küçük, bağımlılıksız üreteç (cyrb128 + mulberry32). Aynı tohum aynı diziyi verir. */
function seededRandom(seed: string): () => number {
  let h1 = 1779033703;
  let h2 = 3144134277;
  let h3 = 1013904242;
  let h4 = 2773480762;
  for (let index = 0; index < seed.length; index++) {
    const code = seed.charCodeAt(index);
    h1 = h2 ^ Math.imul(h1 ^ code, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ code, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ code, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ code, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  let state = (h1 ^ h2 ^ h3 ^ h4) >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(items: readonly T[], random: () => number): T[] {
  const result = [...items];
  for (let index = result.length - 1; index > 0; index--) {
    const other = Math.floor(random() * (index + 1));
    [result[index], result[other]] = [result[other]!, result[index]!];
  }
  return result;
}

/**
 * Kadroyu takımlara dağıtır. Kategori ayrı ayrı bölünür: her takım o kategoriden ya `taban` ya `taban + 1` kişi alır
 * (taban = kişi sayısı ÷ takım sayısı, aşağı yuvarlanmış). Fazlalık çıkan takımlar tohumdan seçilir; iki kategorinin
 * fazlalığı art arda sıralanıp takımlara dönüşümlü verildiği için takım büyüklükleri en çok bir kişi farklı olur.
 * Kadro önce kimliğe göre sıralanır: veritabanından hangi sırayla gelirse gelsin sonuç aynıdır.
 */
export function planTeams(roster: readonly RosterEntry[], rules: TeamRules, seed: string): PlannedTeam[] {
  const assessment = assessRoster(roster, rules);
  if (!assessment.feasible) throw new Error(`Kadro kurala uymuyor: ${assessment.problems.join(' ')}`);

  const random = seededRandom(seed);
  const ordered = [...roster].sort((a, b) =>
    a.participantId < b.participantId ? -1 : a.participantId > b.participantId ? 1 : 0,
  );
  const groups = {
    programmer: shuffle(
      ordered.filter((entry) => entry.category === 'programmer'),
      random,
    ),
    designer: shuffle(
      ordered.filter((entry) => entry.category === 'designer'),
      random,
    ),
  };
  const teamOrder = shuffle(
    Array.from({ length: rules.teamCount }, (_, index) => index),
    random,
  );

  const sizes = (category: Category) => {
    const total = groups[category].length;
    return { base: Math.floor(total / rules.teamCount), extra: total % rules.teamCount };
  };
  const programmers = sizes('programmer');
  const designers = sizes('designer');

  // Fazlalık sırası: önce programcı fazlalıkları, ardından tasarımcı fazlalıkları, takımlara dönüşümlü.
  const extraProgrammer = new Set<number>();
  const extraDesigner = new Set<number>();
  for (let step = 0; step < programmers.extra + designers.extra; step++) {
    const team = teamOrder[step % rules.teamCount]!;
    (step < programmers.extra ? extraProgrammer : extraDesigner).add(team);
  }
  // Aynı takım iki kez aynı kategoriden fazlalık alamaz: kategori başına fazlalık takım sayısından azdır (extra < teamCount).

  const taken = { programmer: 0, designer: 0 };
  const deal = (category: Category, count: number) => {
    const slice = groups[category].slice(taken[category], taken[category] + count);
    taken[category] += count;
    return slice.map((entry) => entry.participantId);
  };

  return Array.from({ length: rules.teamCount }, (_, index) => ({
    number: index + 1,
    participantIds: [
      ...deal('programmer', programmers.base + (extraProgrammer.has(index) ? 1 : 0)),
      ...deal('designer', designers.base + (extraDesigner.has(index) ? 1 : 0)),
    ],
  }));
}

/** Kullanıcıya gösterilecek tek cümle: kadro neden takım kurmaya yetmiyor. */
export const describeProblems = (assessment: Assessment) =>
  `Takımlar kurulamaz. ${assessment.problems.join(' ')}`;
