import { APPLICATION_STATUSES, applicationsQuerySchema, CATEGORIES, CATEGORY_LABELS } from '@gamejam/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { Button, EmptyState, Field, Notice, Select, textLink } from '@/components/ui';
import { APPLICATION_STATUS_LABELS } from '@/lib/labels';
import { listApplications } from '@/lib/server-api';
import { formatDateTime } from '@/lib/time';

export const metadata: Metadata = { title: 'Başvurular' };

const PAGE_SIZE = 20;
const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

const STATUS_OPTIONS = APPLICATION_STATUSES.map((value) => ({
  value,
  label: APPLICATION_STATUS_LABELS[value],
}));
const CATEGORY_OPTIONS = CATEGORIES.map((value) => ({ value, label: CATEGORY_LABELS[value] }));

const SCAN_TEXT = {
  quarantined: 'Taranıyor',
  clean: 'Hazır',
  rejected: 'Reddedildi',
  scan_failed: 'Taranamadı',
} as const;

export default async function ApplicationsPage({
  params,
  searchParams,
}: {
  params: Promise<{ eventId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ eventId }, raw] = await Promise.all([params, searchParams]);
  const parsed = applicationsQuerySchema.safeParse({
    page: first(raw.page),
    pageSize: PAGE_SIZE,
    status: first(raw.status),
    category: first(raw.category),
    search: first(raw.search),
  });
  const invalidFilter = !parsed.success;
  const query = parsed.success ? parsed.data : applicationsQuerySchema.parse({ pageSize: PAGE_SIZE });

  const apiQuery = new URLSearchParams({ page: String(query.page), pageSize: String(PAGE_SIZE) });
  if (query.status) apiQuery.set('status', query.status);
  if (query.category) apiQuery.set('category', query.category);
  if (query.search) apiQuery.set('search', query.search);
  const list = await listApplications(eventId, apiQuery);
  if (!list) notFound();

  const base = `/panel/${eventId}/basvurular`;
  const filtered = Boolean(query.status || query.category || query.search);
  const pages = Math.max(1, Math.ceil(list.total / list.pageSize));
  const link = (page: number) => {
    const next = new URLSearchParams();
    if (query.status) next.set('status', query.status);
    if (query.category) next.set('category', query.category);
    if (query.search) next.set('search', query.search);
    if (page > 1) next.set('page', String(page));
    const text = next.toString();
    return text ? `${base}?${text}` : base;
  };
  // Süzgeçle ya da silinmeyle sayfa sayısı azaldıysa eski bir adres boş sayfa göstermesin: son sayfaya gider.
  if (list.items.length === 0 && list.total > 0 && query.page > pages) redirect(link(pages));

  return (
    <>
      <p className="max-w-prose text-ink-soft">
        Gönderilmiş başvurular, başvuru sırasıyla. Taslaklar yalnızca durum olarak seçilirse görünür.
      </p>

      <form method="get" className="mt-6 grid items-end gap-4 sm:grid-cols-[minmax(0,1fr)_12rem_12rem_auto]">
        <Field
          name="search"
          label="Ad, e-posta ya da öğrenci no"
          defaultValue={query.search ?? ''}
          autoComplete="off"
        />
        <Select
          name="status"
          label="Durum"
          options={STATUS_OPTIONS}
          placeholder="Taslak dışında hepsi"
          defaultValue={query.status ?? ''}
        />
        <Select
          name="category"
          label="Kategori"
          options={CATEGORY_OPTIONS}
          placeholder="Hepsi"
          defaultValue={query.category ?? ''}
        />
        <Button type="submit" variant="quiet">
          Filtrele
        </Button>
      </form>
      {invalidFilter && (
        <div className="mt-4">
          <Notice tone="danger">Süzgeç değeri geçersizdi, bütün başvurular gösteriliyor.</Notice>
        </div>
      )}

      {list.items.length === 0 ? (
        <div className="mt-8">
          <EmptyState title={filtered ? 'Bu süzgece uyan başvuru yok' : 'Henüz gönderilmiş başvuru yok'}>
            {filtered ? (
              <Link href={base} className={textLink}>
                Süzgeci temizle
              </Link>
            ) : (
              'Adaylar başvurunca burada görünür.'
            )}
          </EmptyState>
        </div>
      ) : (
        <>
          <p className="mt-6 text-ink-soft">{list.total} başvuru</p>
          <div className="mt-2 overflow-x-auto">
            <table className="w-full min-w-[56rem] border-collapse text-left">
              <caption className="sr-only">Başvurular</caption>
              <thead>
                <tr className="border-b border-line text-[0.9375rem] text-ink-soft">
                  {[
                    'No',
                    'Ad soyad',
                    'Kategori',
                    'Öğrenci no',
                    'Fakülte ve bölüm',
                    'Sınıf',
                    'Not ort.',
                    'Durum',
                    'Transkript',
                    'Gönderildi',
                  ].map((heading) => (
                    <th key={heading} scope="col" className="py-2 pr-4 font-semibold whitespace-nowrap">
                      {heading}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {list.items.map((item) => (
                  <tr key={item.id} className="border-b border-line align-top">
                    <td className="py-3 pr-4 tabular-nums">{item.number}</td>
                    <td className="py-3 pr-4 font-semibold wrap-anywhere">
                      <Link href={`${base}/${item.id}`} className={textLink}>
                        {item.fullName ?? item.email}
                      </Link>
                    </td>
                    <td className="py-3 pr-4">{item.category ? CATEGORY_LABELS[item.category] : '—'}</td>
                    <td className="py-3 pr-4 tabular-nums">{item.studentNo ?? '—'}</td>
                    <td className="py-3 pr-4">
                      {item.facultyName ?? '—'}
                      {item.departmentName && (
                        <span className="block text-ink-soft">{item.departmentName}</span>
                      )}
                    </td>
                    <td className="py-3 pr-4">
                      {item.classYear === null ? '—' : item.classYear === 0 ? 'Hazırlık' : item.classYear}
                    </td>
                    <td className="py-3 pr-4 tabular-nums">
                      {item.gpa === null ? '—' : String(item.gpa).replace('.', ',')}
                    </td>
                    <td className="py-3 pr-4 whitespace-nowrap">{APPLICATION_STATUS_LABELS[item.status]}</td>
                    <td className="py-3 pr-4 whitespace-nowrap">
                      {item.transcriptStatus ? SCAN_TEXT[item.transcriptStatus] : '—'}
                    </td>
                    <td className="py-3 pr-4 whitespace-nowrap text-ink-soft">
                      {item.submittedAt ? formatDateTime(item.submittedAt) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {pages > 1 && (
            <nav aria-label="Sayfalar" className="mt-4 flex flex-wrap items-center gap-4">
              {query.page > 1 && (
                <Link href={link(query.page - 1)} className={textLink}>
                  Önceki
                </Link>
              )}
              <span className="text-ink-soft">
                Sayfa {query.page} / {pages}
              </span>
              {query.page < pages && (
                <Link href={link(query.page + 1)} className={textLink}>
                  Sonraki
                </Link>
              )}
            </nav>
          )}
        </>
      )}
    </>
  );
}
