import { CATEGORY_LABELS, CLASS_YEAR_LABELS } from '@gamejam/shared';
import type { ApplicationView } from '@/lib/server-api';

function answerText(value: unknown): string {
  if (Array.isArray(value)) return value.join(', ');
  if (typeof value === 'boolean') return value ? 'Evet' : 'Hayır';
  return value === null || value === undefined ? '' : String(value);
}

/** Başvurunun salt okunur özeti: kilitlenmiş, kapanmış ya da süresi geçmiş başvuruda form yerine gösterilir. */
export function ApplicationSummary({ view }: { view: ApplicationView }) {
  const app = view.application;
  if (!app) return null;
  const faculty = view.faculties.find((item) => item.id === app.facultyId);
  const department = faculty?.departments.find((item) => item.id === app.departmentId);
  const rows: [string, string][] = [
    ['Ad soyad', app.fullName ?? ''],
    ['Kategori', app.category ? CATEGORY_LABELS[app.category] : ''],
    ['Telefon', app.phone ?? ''],
    ['Öğrenci numarası', app.studentNo ?? ''],
    ['Fakülte', faculty?.name ?? ''],
    ['Bölüm', department?.name ?? ''],
    ['Sınıf', app.classYear === null ? '' : (CLASS_YEAR_LABELS[app.classYear] ?? String(app.classYear))],
    ['Not ortalaması', app.gpa === null ? '' : String(app.gpa).replace('.', ',')],
    ['GitHub', app.githubUsername ?? ''],
    ['Portfolyo', app.portfolioUrl ?? ''],
    ['Teknolojiler', app.technologies.join(', ')],
    ['Deneyim', app.experience ?? ''],
    ['Motivasyon', app.motivation ?? ''],
    ...view.form.fields.map((field): [string, string] => [
      field.label,
      answerText(app.extraAnswers[field.key]),
    ]),
  ];
  return (
    <dl className="grid gap-x-8 gap-y-3 sm:grid-cols-[12rem_minmax(0,1fr)]">
      {rows.map(([term, value]) => (
        <div key={term} className="contents">
          <dt className="font-semibold">{term}</dt>
          <dd className="mb-2 whitespace-pre-line text-ink wrap-anywhere sm:mb-0">
            {value || <span className="text-ink-soft">Yazılmadı</span>}
          </dd>
        </div>
      ))}
    </dl>
  );
}
