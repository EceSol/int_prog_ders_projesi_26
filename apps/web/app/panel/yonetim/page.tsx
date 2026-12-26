import { adminEventsQuerySchema, EVENT_STATUSES } from '@gamejam/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { Button, EmptyState, Field, Notice, Select, textLink } from '@/components/ui';
import { EVENT_STATUS_LABELS } from '@/lib/labels';
import { getMe, listAdminEvents } from '@/lib/server-api';
import { CreateEventForm } from './create-event-form';

export const metadata: Metadata = { title: 'Yönetim' };

const PAGE_SIZE = 20;

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

const STATUS_OPTIONS = EVENT_STATUSES.map((value) => ({ value, label: EVENT_STATUS_LABELS[value] }));

export default async function AdminPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const me = await getMe();
  if (!me) redirect('/giris');
  // Yönetici olmayan için bu sayfa hiç yok sayılır; asıl kapı API'deki AdminOnly.
  if (!me.isAdmin) notFound();

  const raw = await searchParams;
  const parsed = adminEventsQuerySchema.safeParse({
    page: first(raw.page),
    pageSize: PAGE_SIZE,
    search: first(raw.search),
    year: first(raw.year),
    status: first(raw.status),
  });
  const invalidFilter = !parsed.success;
  const query = parsed.success ? parsed.data : adminEventsQuerySchema.parse({ pageSize: PAGE_SIZE });

  const apiQuery = new URLSearchParams({ page: String(query.page), pageSize: String(PAGE_SIZE) });
  if (query.search) apiQuery.set('search', query.search);
  if (query.year) apiQuery.set('year', String(query.year));
  if (query.status) apiQuery.set('status', query.status);

  // Kopyalanacak etkinlik listesi süzgeçten bağımsız: en yeni 100 etkinlik.
  const [list, sourceList] = await Promise.all([
    listAdminEvents(apiQuery),
    listAdminEvents(new URLSearchParams({ pageSize: '100' })),
  ]);
  if (!list || !sourceList) notFound();

  const newestYear = sourceList.items.reduce((max, event) => Math.max(max, event.year), 0);
  const pages = Math.max(1, Math.ceil(list.total / list.pageSize));

  const link = (page: number) => {
    const next = new URLSearchParams();
    if (query.search) next.set('search', query.search);
    if (query.year) next.set('year', String(query.year));
    if (query.status) next.set('status', query.status);
    if (page > 1) next.set('page', String(page));
    const text = next.toString();
    return text ? `/panel/yonetim?${text}` : '/panel/yonetim';
  };

  // Eski bir adres son sayfanın ötesini gösterebilir (örn. ikinci sayfadaki son taslak yayınlanınca ya da silinince):
  // sonuç var ama bu sayfa boş. Süzgeçler korunarak son sayfaya gidilir; "etkinlik yok" denmez.
  if (list.items.length === 0 && list.total > 0 && query.page > pages) redirect(link(pages));

  return (
    <>
      <h1 className="text-3xl font-bold tracking-tight">Yönetim</h1>
      <p className="mt-2 max-w-prose text-ink-soft">Bütün etkinlikler ve yeni etkinlik oluşturma.</p>

      <div className="mt-4 flex flex-wrap gap-4">
        <Link href="/panel/yonetim/kullanicilar" className={textLink}>
          Kullanıcı yönetimi
        </Link>
        <Link href="/panel/yonetim/raporlar" className={textLink}>
          Raporlar
        </Link>
      </div>

      <section aria-labelledby="etkinlikler" className="mt-10">
        <h2 id="etkinlikler" className="text-2xl font-bold">
          Etkinlikler
        </h2>
        <form method="get" className="mt-4 grid items-end gap-4 sm:grid-cols-[minmax(0,1fr)_8rem_11rem_auto]">
          <Field name="search" label="Ada göre ara" defaultValue={query.search ?? ''} autoComplete="off" />
          <Field
            name="year"
            label="Yıl"
            defaultValue={query.year ? String(query.year) : ''}
            inputMode="numeric"
            autoComplete="off"
          />
          <Select
            name="status"
            label="Durum"
            options={STATUS_OPTIONS}
            placeholder="Hepsi"
            defaultValue={query.status ?? ''}
          />
          <Button type="submit" variant="quiet">
            Filtrele
          </Button>
        </form>
        {invalidFilter && (
          <div className="mt-4">
            <Notice tone="danger">Süzgeç değeri geçersizdi, bütün etkinlikler gösteriliyor.</Notice>
          </div>
        )}

        {list.items.length === 0 ? (
          <div className="mt-6">
            <EmptyState
              title={
                query.search || query.year || query.status
                  ? 'Bu süzgece uyan etkinlik yok'
                  : 'Henüz etkinlik yok'
              }
            >
              {query.search || query.year || query.status ? (
                <Link href="/panel/yonetim" className={textLink}>
                  Süzgeci temizle
                </Link>
              ) : (
                'Aşağıdan ilk etkinliği oluştur.'
              )}
            </EmptyState>
          </div>
        ) : (
          <>
            <p className="mt-6 text-ink-soft">{list.total} etkinlik</p>
            <ul className="mt-2 divide-y divide-line border-y border-line">
              {list.items.map((event) => (
                <li key={event.id} className="flex flex-wrap items-baseline gap-x-6 gap-y-1 py-4">
                  <h3 className="mr-auto text-lg font-semibold wrap-anywhere">
                    <Link href={`/panel/${event.id}`} className={textLink}>
                      {event.name}
                    </Link>
                  </h3>
                  <span className="text-ink-soft">{event.year}</span>
                  <span className="min-w-20">{EVENT_STATUS_LABELS[event.status]}</span>
                  <span className="flex gap-4">
                    <Link href={`/panel/${event.id}/ayarlar`} className={textLink}>
                      Ayarlar
                    </Link>
                    {event.status !== 'draft' && (
                      <Link href={`/etkinlik/${event.slug}`} className={textLink}>
                        Sayfa
                      </Link>
                    )}
                  </span>
                </li>
              ))}
            </ul>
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
      </section>

      <section aria-labelledby="yeni-etkinlik" className="mt-14 border-t border-line pt-10">
        <h2 id="yeni-etkinlik" className="text-2xl font-bold">
          Yeni etkinlik
        </h2>
        <p className="mt-1 mb-6 max-w-prose text-ink-soft">
          Etkinlik taslak olarak açılır. Tarihleri girip yayınlayana kadar yalnızca organizatörler görür.
        </p>
        <CreateEventForm
          defaultYear={newestYear > 0 ? String(newestYear + 1) : ''}
          sources={sourceList.items.map((event) => ({
            value: event.id,
            label: `${event.name} (${event.year})`,
          }))}
        />
      </section>
    </>
  );
}
