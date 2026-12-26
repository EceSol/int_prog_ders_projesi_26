import {
  CATEGORIES,
  CATEGORY_LABELS,
  eventReportQuerySchema,
  eventReportSections,
  formatReportMetric,
  formatReportPercent,
  REPORT_FILTER_NOTE,
  type EventReport,
  type ReportCount,
} from '@gamejam/shared';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { td, th } from '@/components/data-table';
import { Button, buttonClass, EmptyState, Notice, Select } from '@/components/ui';
import { formatDateTime } from '@/lib/format';
import { getJson, getPanelEvent } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Raporlar' };

const CATEGORY_OPTIONS = CATEGORIES.map((value) => ({ value, label: CATEGORY_LABELS[value] }));

export default async function EventReportsPage({
  params,
  searchParams,
}: {
  params: Promise<{ eventId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const event = await getPanelEvent((await params).eventId);
  if (!event) notFound();
  const raw = await searchParams;
  const parsed = eventReportQuerySchema.safeParse({ category: raw.category, facultyId: raw.facultyId });
  const filter = parsed.success ? parsed.data : {};
  const query = new URLSearchParams();
  if (filter.category) query.set('category', filter.category);
  if (filter.facultyId) query.set('facultyId', filter.facultyId);
  const suffix = query.size ? `?${query}` : '';
  const base = `/events/${event.id}/reports`;
  const result = await getJson<EventReport>(base + suffix);

  return (
    <>
      <h1 className="text-3xl font-bold tracking-tight">Raporlar</h1>
      {result.kind !== 'ok' ? (
        <div className="mt-6">
          <Notice tone="danger">
            {result.kind === 'missing'
              ? 'Raporu bu hesapla görüntüleyemezsin.'
              : 'Rapor şu an yüklenemedi. Sayfayı yenileyip yeniden dene.'}
          </Notice>
        </div>
      ) : (
        <>
          <p className="mt-2 text-ink-soft">{REPORT_FILTER_NOTE}</p>
          <form
            method="get"
            className="mt-4 grid gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end"
          >
            <Select
              name="category"
              label="Kategori"
              options={CATEGORY_OPTIONS}
              placeholder="Tümü"
              defaultValue={filter.category ?? ''}
            />
            <Select
              name="facultyId"
              label="Fakülte"
              options={result.data.facultyOptions.map(({ id, name }) => ({ value: id, label: name }))}
              placeholder="Tümü"
              defaultValue={filter.facultyId ?? ''}
              className="min-w-0"
            />
            <Button type="submit" variant="quiet">
              Süz
            </Button>
          </form>
          {!parsed.success && (
            <div className="mt-4">
              <Notice tone="danger">Süzgeç değeri geçersizdi, tüm başvurular gösteriliyor.</Notice>
            </div>
          )}
          <div className="mt-6 flex flex-wrap gap-3">
            <a href={`/api${base}.csv${suffix}`} className={buttonClass('quiet')}>
              CSV olarak indir
            </a>
            <a href={`/api${base}.pdf${suffix}`} className={buttonClass('quiet')}>
              PDF olarak indir
            </a>
          </div>
          <p className="mt-3 text-ink-soft">
            Üretim zamanı{' '}
            <time dateTime={result.data.generatedAt}>{formatDateTime(result.data.generatedAt)}</time>
          </p>
          <ReportSections report={result.data} filtered={query.size > 0} />
        </>
      )}
    </>
  );
}

function ReportSections({ report, filtered }: { report: EventReport; filtered: boolean }) {
  const noApplications = report.applications.total === 0 && report.applications.drafts === 0;
  const empty =
    !filtered &&
    noApplications &&
    report.training.plannedMinutes === 0 &&
    report.earnings.totalKurus === 0 &&
    !report.budget.distribution.some(({ plannedKurus, actualKurus }) => plannedKurus || actualKurus) &&
    report.competition.teams === 0 &&
    !report.jury.results;
  return (
    <>
      {empty && (
        <div className="mt-8">
          <EmptyState title="Henüz raporlanacak kayıt yok">
            Başvurular, eğitimler ve yarışma kayıtları eklendikçe sayılar burada görünür.
          </EmptyState>
        </div>
      )}
      {eventReportSections(report).map((section) => (
        <section key={section.title} className="mt-8">
          <h2 className="mb-3 text-xl font-bold">{section.title}</h2>
          <dl className="grid gap-x-5 gap-y-3 rounded-control border border-line p-3 sm:grid-cols-2">
            {section.metrics.map((metric) => (
              <div key={metric.label} className="flex items-baseline justify-between gap-3">
                <dt className="text-ink-soft">{metric.label}</dt>
                <dd className="shrink-0 font-semibold tabular-nums">{formatReportMetric(metric)}</dd>
              </div>
            ))}
          </dl>
          {section.note && <p className="mt-3 text-ink-soft">{section.note}</p>}
          {section.distributions &&
            (report.applications.total ? (
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                {section.distributions.map(({ title, rows }) => (
                  <Distribution key={title} title={title} rows={rows} total={report.applications.total} />
                ))}
              </div>
            ) : (
              !empty && (
                <p className="mt-3 text-ink-soft">
                  {filtered ? 'Bu süzgece uyan gönderilmiş başvuru yok.' : 'Henüz gönderilmiş başvuru yok.'}
                </p>
              )
            ))}
        </section>
      ))}
    </>
  );
}

function Distribution({ title, rows, total }: { title: string; rows: ReportCount[]; total: number }) {
  return (
    <div className="min-w-0 rounded-control border border-line">
      <table className="w-full table-fixed">
        <caption className="px-3 py-2.5 text-left font-bold">{title}</caption>
        <colgroup>
          <col />
          <col className="w-15" />
          <col className="w-25" />
        </colgroup>
        <thead className="border-y border-line">
          <tr>
            <th scope="col" className={th}>
              Grup
            </th>
            <th scope="col" className={th}>
              Sayı
            </th>
            <th scope="col" className={th}>
              Oran
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map(({ label, count }) => {
            const ratio = (count * 100) / total;
            return (
              <tr key={label}>
                <th scope="row" className={`${td} text-left font-medium wrap-anywhere`}>
                  {label}
                </th>
                <td className={`${td} tabular-nums`}>{count}</td>
                <td className={`${td} tabular-nums`}>
                  {formatReportPercent(ratio)}
                  <svg
                    aria-hidden="true"
                    width="100%"
                    height="6"
                    viewBox="0 0 100 6"
                    preserveAspectRatio="none"
                    className="mt-1 block rounded-full border border-line"
                  >
                    <rect width={ratio} height="6" className="fill-action" />
                  </svg>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
