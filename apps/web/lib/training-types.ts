import type {
  ATTENDANCE_STATUSES,
  EARNING_STATUSES,
  MATERIAL_KINDS,
  TRAINING_STAFF_ROLES,
  TRAINING_STATUSES,
} from '@gamejam/shared';

/** API'nin döndürdüğü şekiller (tarihler JSON'da ISO metni olarak gelir). */

export type TrainingStatus = (typeof TRAINING_STATUSES)[number];
export type StaffRole = (typeof TRAINING_STAFF_ROLES)[number];
export type MaterialKind = (typeof MATERIAL_KINDS)[number];
export type EarningStatus = (typeof EARNING_STATUSES)[number];
export type AttendanceStatus = (typeof ATTENDANCE_STATUSES)[number];

export interface StaffMember {
  id: string;
  userId: string;
  name: string;
  role: StaffRole;
}

export interface TrainingItem {
  id: string;
  title: string;
  description: string;
  location: string;
  startsAt: string;
  endsAt: string;
  status: TrainingStatus;
  staff: StaffMember[];
  /** Organizatör ya da bu eğitimin ekibi: materyal ekler, yoklama alır, soru cevaplar. */
  canManage: boolean;
}

export interface MaterialItem {
  id: string;
  kind: MaterialKind;
  title: string;
  body: string | null;
  url: string | null;
  createdAt: string;
  uploaderName: string;
  file: { name: string; sizeBytes: number; ready: boolean } | null;
}

export interface QuestionItem {
  id: string;
  body: string;
  answer: string | null;
  answeredAt: string | null;
  createdAt: string;
  authorName: string;
  mine: boolean;
}

export type FeedbackView =
  | {
      kind: 'team';
      count: number;
      average: number | null;
      items: { rating: number; comment: string; createdAt: string }[];
    }
  | {
      kind: 'participant';
      mine: { rating: number; comment: string } | null;
      canSubmit: boolean;
      reason: string | null;
    };

export interface SessionItem {
  id: string;
  title: string;
  startsAt: string;
  endsAt: string;
  lateAfterMinutes: number;
  qrRotationSeconds: number;
  qrOpen: boolean;
  /** Yalnızca yönetenlere. */
  qrOpenUntil?: string | null;
  counts?: Record<AttendanceStatus, number>;
  /** Yalnızca katılımcıya. */
  myRecord?: { status: AttendanceStatus; method: 'qr' | 'manual'; recordedAt: string } | null;
}

export interface RosterRow {
  participantId: string;
  name: string;
  email: string;
  participantStatus: 'active' | 'left' | 'cancelled';
  record: { status: AttendanceStatus; method: 'qr' | 'manual'; note: string; recordedAt: string } | null;
  changes: {
    fromStatus: AttendanceStatus;
    toStatus: AttendanceStatus;
    reason: string;
    changedBy: string;
    createdAt: string;
  }[];
}

export interface SessionDetail {
  session: {
    id: string;
    trainingId: string;
    trainingTitle: string;
    title: string;
    startsAt: string;
    endsAt: string;
    lateAfterMinutes: number;
  };
  roster: RosterRow[];
}

export interface QrView {
  token: string;
  url: string;
  rotatesAt: string;
  rotationSeconds: number;
  openUntil: string;
  /** Sunucu saati: ekran kendi saatini değil bunu esas alır. */
  now: string;
}

export interface LedgerEntry {
  id: string;
  trainingId: string;
  trainingTitle: string;
  trainingStartsAt: string;
  userId: string;
  userName: string;
  role: StaffRole;
  plannedMinutes: number;
  actualMinutes: number | null;
  approvedMinutes: number | null;
  effectiveMinutes: number | null;
  hourlyRateKurus: number | null;
  amountKurus: number | null;
  adjustmentKurus: number;
  totalKurus: number;
  status: EarningStatus;
  approvedAt: string | null;
  paidAt: string | null;
  paymentNote: string | null;
  adjustments: {
    id: string;
    previousMinutes: number;
    newMinutes: number;
    deltaKurus: number;
    reason: string;
    createdBy: string;
    createdAt: string;
  }[];
}

export interface EarningsView {
  scope: 'all' | 'mine';
  items: LedgerEntry[];
  people: { userId: string; name: string; totalKurus: number }[];
  totalKurus: number;
}

export interface RateCard {
  id: string;
  role: StaffRole;
  userId: string | null;
  userName: string | null;
  trainingId: string | null;
  trainingTitle: string | null;
  hourlyRateKurus: number;
  createdAt: string;
  retiredAt: string | null;
}

export interface EventStaffRow {
  id: string;
  role: string;
  userId: string;
  name: string;
  email: string;
}

interface RateStats {
  present: number;
  late: number;
  excused: number;
  absent: number;
  missing: number;
  denominator: number;
  rate: number | null;
}

export interface AttendanceSummary {
  threshold: number;
  lateCountsAsPercent: number;
  excusedLeavesDenominator: boolean;
  finishedSessions: number;
  belowCount: number;
  items: (RateStats & { participantId: string; name: string; email: string; below: boolean })[];
}

export interface MyAttendance extends RateStats {
  threshold: number;
  lateCountsAsPercent: number;
  excusedLeavesDenominator: boolean;
  below: boolean;
  sessions: {
    id: string;
    title: string;
    trainingTitle: string;
    startsAt: string;
    status: AttendanceStatus | null;
  }[];
}
