import type { ApplicationStatus, Category } from '@gamejam/shared';

/** Seçim modülünün API cevapları. Sunucu ve tarayıcı kodu aynı tipleri kullanır. */

export interface CriterionView {
  id: string;
  name: string;
  description: string;
  minScore: number;
  maxScore: number;
  weight: number;
  position: number;
}

export interface CriteriaSetView {
  id: string;
  version: number;
  status: 'draft' | 'active' | 'retired';
  lockedAt: string | null;
  createdAt: string;
  weightTotal: number;
  /** Ölçüt listesinin özeti: etkinleştirirken gönderilir; taslak arada değiştiyse API reddeder. */
  revision: string;
  criteria: CriterionView[];
}

export interface SelectionOverview {
  stageEnded: boolean | null;
  criteriaSet: { id: string; version: number } | null;
  evaluatorsPerApplication: number;
  counts: { candidates: number; awaitingAssignment: number; evaluating: number; complete: number };
  evaluators: { id: string; name: string; pending: number; submitted: number; recused: number }[];
  awaiting: {
    applicationId: string;
    number: number;
    fullName: string;
    category: Category;
    assigned: number;
  }[];
  /** Değerlendiricisi tamam ama puanları henüz tamamlanmamış başvurular: kim ne kadar yapmış, kim bekliyor. */
  scoring: {
    applicationId: string;
    number: number;
    fullName: string;
    category: Category;
    assigned: number;
    submitted: number;
    /** Puanını henüz göndermemiş değerlendiricilerin adları. */
    waitingOn: string[];
  }[];
}

export interface MyAssignments {
  criteriaSet: { id: string; version: number } | null;
  items: {
    id: string;
    status: 'pending' | 'submitted' | 'recused';
    submittedAt: string | null;
    applicationNumber: number;
    applicantName: string;
    category: Category;
    classYear: number;
    applicationStatus: ApplicationStatus;
    rescore: boolean;
  }[];
}

export interface GithubCard {
  username: string | null;
  state: 'fresh' | 'stale' | 'unavailable' | 'none';
  summary: {
    publicRepos: number;
    followers: number;
    languages: Record<string, number>;
    lastPushAt: string | null;
    createdAt: string;
  } | null;
  fetchedAt: string | null;
  error: 'not_found' | 'unavailable' | 'rate_limited' | null;
  profileUrl: string | null;
}

export interface AssignmentDetail {
  id: string;
  status: 'pending' | 'submitted' | 'recused';
  privateNote: string;
  recusedReason: string | null;
  submittedAt: string | null;
  current: boolean;
  criteria: Pick<CriterionView, 'id' | 'name' | 'description' | 'minScore' | 'maxScore' | 'weight'>[];
  scores: Record<string, number>;
  application: {
    id: string;
    number: number;
    status: ApplicationStatus;
    fullName: string;
    category: Category;
    classYear: number;
    gpa: number;
    faculty: string | null;
    department: string | null;
    experience: string | null;
    technologies: string[] | null;
    motivation: string | null;
    portfolioUrl: string | null;
  };
  github: GithubCard;
}

export type Outcome = 'selected' | 'waitlisted' | 'rejected';

export interface ListSummary {
  id: string;
  version: number;
  status: 'draft' | 'final' | 'superseded';
  reason: string | null;
  createdAt: string;
  finalizedAt: string | null;
  createdByName: string;
  selected: number;
  waitlisted: number;
  rejected: number;
  /** Elle taşınmış kayıt sayısı: taslak yerine yenisi açılırsa bunlar kaybolur. */
  manual: number;
  /** Yalnızca taslakta: içerik sürümü. Yeni liste açarken "gördüğüm taslak bu" diye API'ye gönderilir. */
  revision: string | null;
}

export interface ListEntry {
  id: string;
  applicationId: string;
  applicationNumber: number;
  applicationStatus: ApplicationStatus;
  fullName: string;
  classYear: number;
  gpa: number;
  category: Category;
  outcome: Outcome;
  rank: number;
  score: number;
  breakdown: Record<string, number>;
  isManual: boolean;
  manualReason: string | null;
}

export interface ListDetail {
  id: string;
  version: number;
  status: 'draft' | 'final' | 'superseded';
  reason: string | null;
  createdAt: string;
  finalizedAt: string | null;
  createdByName: string | null;
  correction: boolean;
  criteriaSet: { id: string; version: number };
  criteria: { id: string; name: string; weight: number; minScore: number; maxScore: number }[];
  settings: { scoreThreshold: number; scoreGapAlert: number };
  quotas: { category: Category; capacity: number; waitlistCapacity: number }[];
  entries: ListEntry[];
  missing: {
    applicationId: string;
    number: number;
    fullName: string;
    assigned: number;
    submitted: number;
    required: number;
  }[];
  /** true: taslak açıldıktan sonra listeye girebilecek adaylar değişti; kesinleştirmeden önce yeniden hesaplanmalı. */
  stale: boolean;
}

/** Bir başvurunun, puanını gönderen değerlendiriciye açılan öteki değerlendirmeleri. */
export interface ApplicationEvaluations {
  applicationId: string;
  criteriaSets: {
    id: string;
    version: number;
    criteria: { id: string; name: string; minScore: number; maxScore: number; weight: number }[];
    evaluations: {
      assignmentId: string;
      evaluatorName: string;
      mine: boolean;
      privateNote: string;
      submittedAt: string | null;
      scores: Record<string, number>;
    }[];
  }[];
}

/** Listede ve CSV'de görünen işaretler; API'deki `entryFlags` ile aynı kurallar. */
export function entryFlags(entry: Pick<ListEntry, 'breakdown' | 'isManual'>): string[] {
  return [
    entry.breakdown.disputed === 1 ? 'Tartışmalı' : null,
    entry.breakdown.previousRejection === 1 ? 'Önceki ret' : null,
    entry.breakdown.priorityClass === 1 ? 'Öncelikli sınıf' : null,
    entry.isManual ? 'Elle değiştirildi' : null,
  ].filter((flag): flag is string => flag !== null);
}

/** Saat dilimi sabit: sunucuda ve tarayıcıda aynı yazı çıkar. */
const DATE = new Intl.DateTimeFormat('tr-TR', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Europe/Istanbul',
});
export const formatDateTime = (iso: string | null) => (iso ? DATE.format(new Date(iso)) : '—');

/** Puanı virgüllü gösterir: 82,5 */
export const formatScore = (value: number) =>
  new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 2 }).format(value);
