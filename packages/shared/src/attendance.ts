import type { ATTENDANCE_STATUSES } from './statuses.js';

/** Bir yoklama kaydının durumu: geldi, geç, mazeretli, mazeretsiz. */
export type AttendanceValue = (typeof ATTENDANCE_STATUSES)[number];

/** Devam oranı hesabı. Sunucu ve arayüz aynı fonksiyonu kullanır. */
export interface AttendanceRateInput {
  /** Bitmiş oturumların her biri için kişinin kaydı; kaydı olmayan oturum için null. */
  sessions: readonly (AttendanceValue | null)[];
  /** "Geç" geldi sayılan oranın yüzdesi (örn. 50). */
  lateCountsAsPercent: number;
  /** true ise mazeretli oturum paydadan düşer; false ise payda kalır ama katkısı 0'dır. */
  excusedLeavesDenominator: boolean;
}

export interface AttendanceRateResult {
  present: number;
  late: number;
  excused: number;
  absent: number;
  /** Kaydı hiç olmayan oturum sayısı (mazeretsiz sayılır). */
  missing: number;
  denominator: number;
  /** Yüzde (0–100). Payda sıfırsa (henüz sayılacak oturum yok) null. */
  rate: number | null;
}

type AttendanceCounts = Pick<AttendanceRateResult, 'present' | 'late' | 'excused' | 'absent' | 'missing'>;
type AttendanceRules = Omit<AttendanceRateInput, 'sessions'>;

export function attendanceRateFromCounts(
  counts: AttendanceCounts,
  rules: AttendanceRules,
): AttendanceRateResult {
  const { present, late, excused, absent, missing } = counts;
  const denominator = present + late + absent + missing + (rules.excusedLeavesDenominator ? 0 : excused);
  const rate = denominator > 0 ? (present * 100 + late * rules.lateCountsAsPercent) / denominator : null;
  return { ...counts, denominator, rate };
}

/**
 * payda = bitmiş oturumlar − mazeretliler · geldi = 1 · geç = lateCountsAsPercent/100 · mazeretsiz ya da kayıtsız = 0.
 * Oran, bölme tek seferde yapılarak hesaplanır: (geldi×100 + geç×yüzde) ÷ payda.
 */
export function attendanceRate(input: AttendanceRateInput): AttendanceRateResult {
  let present = 0;
  let late = 0;
  let excused = 0;
  let absent = 0;
  let missing = 0;
  for (const status of input.sessions) {
    if (status === 'present') present++;
    else if (status === 'late') late++;
    else if (status === 'excused') excused++;
    else if (status === 'absent') absent++;
    else missing++;
  }
  return attendanceRateFromCounts({ present, late, excused, absent, missing }, input);
}

/** Eşiğin altında mı? Oran hesaplanamıyorsa (henüz oturum yok) uyarı verilmez. */
export const belowThreshold = (rate: number | null, threshold: number): boolean =>
  rate !== null && rate < threshold;
