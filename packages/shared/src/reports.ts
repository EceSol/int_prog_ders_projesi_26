import { formatKurus } from './earnings.js';
import type { BudgetSummary, BudgetTotals } from './schemas/resources.js';
import { CLASS_YEAR_LABELS } from './schemas/application.js';
import {
  APPLICATION_STATUSES,
  CATEGORY_LABELS,
  type ApplicationStatus,
  type EventStatus,
} from './statuses.js';

export const APPLICATION_STATUS_LABELS: Record<ApplicationStatus, string> = {
  draft: 'Taslak',
  submitted: 'Gönderildi',
  ineligible: 'Uygun değil',
  verified: 'Doğrulandı',
  in_review: 'Değerlendirmede',
  selected: 'Asil',
  waitlisted: 'Yedek',
  rejected: 'Seçilmedi',
  invited: 'Davet edildi',
  confirmed: 'Katılım onaylandı',
  declined: 'Daveti reddetti',
  expired: 'Davet süresi doldu',
  quota_filled: 'Kontenjan doldu',
  withdrawn: 'Geri çekildi',
  left: 'Ayrıldı',
  cancelled: 'İptal edildi',
};

export interface ReportCount {
  label: string;
  count: number;
}

export interface EventReport {
  event: { id: string; name: string; year: number; status: EventStatus };
  generatedAt: string;
  filters: { category: keyof typeof CATEGORY_LABELS | null; faculty: string | null };
  facultyOptions: { id: string; name: string }[];
  applications: {
    total: number;
    drafts: number;
    accepted: number;
    rejected: number;
    reapplicants: number;
    byStatus: Partial<Record<Exclude<ApplicationStatus, 'draft'>, number>>;
    byCategory: Record<keyof typeof CATEGORY_LABELS, number>;
    byFaculty: ReportCount[];
    byDepartment: ReportCount[];
    byClassYear: { year: number; count: number }[];
  };
  training: {
    plannedMinutes: number;
    completedMinutes: number;
    attendanceRate: number | null;
    belowThreshold: number;
  };
  earnings: { pendingKurus: number; approvedKurus: number; paidKurus: number; totalKurus: number };
  budget: BudgetSummary;
  competition: { teams: number; submitted: number; finalized: number; published: number };
  jury: { expected: number; completed: number; results: { awards: number } | null };
}

export type AdminReportItem = EventReport['event'] & {
  applications: number;
  acceptanceRate: number | null;
  participants: number;
  attendanceRate: number | null;
  teams: number;
  published: number;
  trainingCostKurus: number;
};

export type ReportUnit = 'count' | 'hours' | 'percent' | 'lira';
interface ReportMetric {
  label: string;
  value: number | null;
  unit?: ReportUnit;
}
interface ReportSection {
  title: string;
  metrics: ReportMetric[];
  distributions?: { title: string; rows: ReportCount[] }[];
  note?: string;
}

export const REPORT_FILTER_NOTE = 'Kategori ve fakülte süzgeçleri yalnızca başvuru bölümünü etkiler.';

const numberText = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 2 });
export const formatReportNumber = (value: number) => numberText.format(value);
export const formatReportPercent = (value: number | null) =>
  value === null ? '—' : `%${formatReportNumber(value)}`;

export function formatReportMetric({ value, unit }: ReportMetric) {
  if (value === null) return '—';
  if (unit === 'lira') return formatKurus(value);
  if (unit === 'percent') return formatReportPercent(value);
  return formatReportNumber(value) + (unit === 'hours' ? ' sa' : '');
}

export function budgetMetrics(totals: BudgetTotals): ReportMetric[] {
  return [
    { label: 'Planlanan gelir', value: totals.plannedIncomeKurus, unit: 'lira' },
    { label: 'Gerçekleşen gelir', value: totals.actualIncomeKurus, unit: 'lira' },
    { label: 'Planlanan gider', value: totals.plannedExpenseKurus, unit: 'lira' },
    { label: 'Gerçekleşen gider', value: totals.actualExpenseKurus, unit: 'lira' },
    { label: 'Planlanan fark', value: totals.plannedBalanceKurus, unit: 'lira' },
    { label: 'Gerçekleşen fark', value: totals.actualBalanceKurus, unit: 'lira' },
  ];
}

export function eventReportSections(report: EventReport): ReportSection[] {
  const { applications, budget, competition, earnings, jury, training } = report;
  return [
    {
      title: 'Başvuru',
      metrics: [
        { label: 'Toplam başvuru', value: applications.total },
        { label: 'Taslak (toplam dışında)', value: applications.drafts },
        { label: 'Kabul', value: applications.accepted },
        { label: 'Ret', value: applications.rejected },
        { label: 'Önceki yıl reddedilip yeniden başvuran', value: applications.reapplicants },
      ],
      distributions: [
        {
          title: 'Duruma göre',
          rows: APPLICATION_STATUSES.flatMap((status) =>
            status !== 'draft' && applications.byStatus[status]
              ? [{ label: APPLICATION_STATUS_LABELS[status], count: applications.byStatus[status] }]
              : [],
          ),
        },
        {
          title: 'Kategoriye göre',
          rows: (Object.keys(CATEGORY_LABELS) as (keyof typeof CATEGORY_LABELS)[]).map((key) => ({
            label: CATEGORY_LABELS[key],
            count: applications.byCategory[key],
          })),
        },
        { title: 'Fakülteye göre', rows: applications.byFaculty },
        { title: 'Bölüme göre', rows: applications.byDepartment },
        {
          title: 'Sınıfa göre',
          rows: applications.byClassYear.map(({ year, count }) => ({
            label: CLASS_YEAR_LABELS[year] ?? String(year),
            count,
          })),
        },
      ],
    },
    {
      title: 'Eğitim ve devam',
      metrics: [
        { label: 'Planlanan eğitim süresi', value: training.plannedMinutes / 60, unit: 'hours' },
        { label: 'Gerçekleşen eğitim süresi', value: training.completedMinutes / 60, unit: 'hours' },
        { label: 'Genel devam oranı', value: training.attendanceRate, unit: 'percent' },
        { label: 'Devam koşulunu karşılamayan', value: training.belowThreshold },
      ],
    },
    {
      title: 'Hakediş',
      metrics: [
        { label: 'Bekleyen', value: earnings.pendingKurus, unit: 'lira' },
        { label: 'Onaylanan', value: earnings.approvedKurus, unit: 'lira' },
        { label: 'Ödenen', value: earnings.paidKurus, unit: 'lira' },
        { label: 'Toplam etkinlik maliyeti', value: earnings.totalKurus, unit: 'lira' },
      ],
    },
    {
      title: 'Bütçe',
      metrics: budgetMetrics(budget.totals),
    },
    {
      title: 'Yarışma',
      metrics: [
        { label: 'Takım', value: competition.teams },
        { label: 'Teslim eden takım', value: competition.submitted },
        { label: 'Teslimi kesinleşen takım', value: competition.finalized },
        { label: 'Yayımlanan oyun', value: competition.published },
      ],
    },
    {
      title: 'Jüri',
      metrics: [
        { label: 'Beklenen değerlendirme', value: jury.expected },
        { label: 'Tamamlanan değerlendirme', value: jury.completed },
        ...(jury.results ? [{ label: 'Açıklanan ödül', value: jury.results.awards }] : []),
      ],
      note: jury.results ? undefined : 'Jüri sonuçları henüz açıklanmadı.',
    },
  ];
}
