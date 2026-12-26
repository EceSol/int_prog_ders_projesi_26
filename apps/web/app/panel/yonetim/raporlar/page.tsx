import {
  type AdminReportItem,
  adminReportsQuerySchema,
  formatKurus,
  formatReportPercent,
  type Page,
} from '@gamejam/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { TableScroll, td, th } from '@/components/data-table';
import { Button, EmptyState, Field, Notice, textLink } from '@/components/ui';
import { EVENT_STATUS_LABELS } from '@/lib/labels';
import { getJson, getMe } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Yıllar arası raporlar' };

export default async function AdminReportsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const me = await getMe();
  if (!me) redirect('/giris');
  if (!me.isAdmin) notFound();
  const raw = await searchParams;
  const parsed = adminReportsQuerySchema.safeParse({ page: raw.page, year: raw.year });
  const query = parsed.success ? parsed.data : adminReportsQuerySchema.parse({});
  const search = new URLSearchParams({ page: String(query.page), pageSize: String(query.pageSize) });
  if (query.year) search.set('year', String(query.year));
  const result = await getJson<Page<AdminReportItem>>(`/admin/reports?${search}`);
  if (result.kind === 'missing') notFound();

  const pages = result.kind === 'ok' ? Math.max(1, Math.ceil(result.data.total / result.data.pageSize)) : 1;
  const link = (page: number) => {
    const params = new URLSearchParams();
    if (query.year) params.set('year', String(query.year));
    if (page > 1) params.set('page', String(page));
    return `/panel/yonetim/raporlar${params.size ? `?${params}` : ''}`;
  };
  if (result.kind === 'ok' && result.data.total > 0 && query.page > pages) redirect(link(pages));

  return (
    <>
      <h1 className="text-3xl font-bold tracking-tight">Yıllar arası raporlar</h1>
      <p className="mt-2 max-w-prose text-ink-soft">
        Etkinliklerin başvuru, katılım, yarışma ve eğitim maliyeti karşılaştırması.
      </p>
      <form method="get" className="mt-4 grid max-w-sm gap-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
        <Field
          name="year"
          label="Yıl"
          defaultValue={query.year ?? ''}
          inputMode="numeric"
          autoComplete="off"
        />
        <Button type="submit" variant="quiet">
          Süz
        </Button>
      </form>
      {!parsed.success && (
        <div className="mt-4">
          <Notice tone="danger">Süzgeç değeri geçersizdi, tüm etkinlikler gösteriliyor.</Notice>
        </div>
      )}

      <div className="mt-6">
        {result.kind === 'error' ? (
          <Notice tone="danger">Raporlar şu an yüklenemedi. Sayfayı yenileyip yeniden dene.</Notice>
        ) : result.data.items.length === 0 ? (
          <EmptyState title={query.year ? 'Bu yılda etkinlik yok' : 'Henüz etkinlik yok'}>
            {query.year ? (
              <Link href="/panel/yonetim/raporlar" className={textLink}>
                Süzgeci temizle
              </Link>
            ) : (
              'Etkinlikler oluşturuldukça burada görünür.'
            )}
          </EmptyState>
        ) : (
          <>
            <p className="mb-2 text-ink-soft">{result.data.total} etkinlik</p>
            <TableScroll label="Etkinlik karşılaştırması">
              <table className="w-full min-w-[58rem]">
                <thead className="border-b border-line">
                  <tr>
                    {[
                      'Etkinlik',
                      'Yıl',
                      'Durum',
                      'Başvuru',
                      'Kabul oranı',
                      'Katılımcı',
                      'Devam oranı',
                      'Takım',
                      'Yayımlanan oyun',
                      'Eğitim maliyeti',
                    ].map((heading) => (
                      <th key={heading} scope="col" className={th}>
                        {heading}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {result.data.items.map((row) => (
                    <tr key={row.id}>
                      <th scope="row" className={`${td} text-left font-semibold wrap-anywhere`}>
                        <Link href={`/panel/${row.id}/raporlar`} className={textLink}>
                          {row.name}
                        </Link>
                      </th>
                      <td className={td}>{row.year}</td>
                      <td className={td}>{EVENT_STATUS_LABELS[row.status]}</td>
                      <td className={td}>{row.applications}</td>
                      <td className={td}>{formatReportPercent(row.acceptanceRate)}</td>
                      <td className={td}>{row.participants}</td>
                      <td className={td}>{formatReportPercent(row.attendanceRate)}</td>
                      <td className={td}>{row.teams}</td>
                      <td className={td}>{row.published}</td>
                      <td className={`${td} whitespace-nowrap`}>{formatKurus(row.trainingCostKurus)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableScroll>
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
      </div>
    </>
  );
}
