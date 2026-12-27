import { publicMediaQuerySchema } from '@gamejam/shared';
import Link from 'next/link';
import { SkyBand } from '@/components/brand';
import { MediaGallery, MediaPagination } from '@/components/media-gallery';
import { Button, Select, textLink } from '@/components/ui';
import { getMediaArchive } from '@/lib/server-api';

export const metadata = { title: 'Paylaşım arşivi' };

export default async function ArchivePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { event, year, page } = await searchParams;
  const parsed = publicMediaQuerySchema.safeParse({ event, year, page, pageSize: 12 });
  const filters = parsed.success ? parsed.data : publicMediaQuerySchema.parse({ pageSize: 12 });
  const query = new URLSearchParams({ page: String(filters.page), pageSize: String(filters.pageSize) });
  if (filters.event) query.set('event', filters.event);
  if (filters.year) query.set('year', String(filters.year));
  const archive = await getMediaArchive(query);
  const years = [...new Set(archive.events.map(({ year }) => year))].sort((a, b) => b - a);
  return (
    <>
      <SkyBand />
      <main className="mx-auto grid max-w-5xl min-w-0 gap-8 px-5 py-12 sm:px-8">
        <header className="grid gap-2">
          <Link className={`${textLink} justify-self-start`} href="/#etkinlikler">
            Etkinlikler
          </Link>
          <h1 className="text-4xl font-bold tracking-tight">Paylaşım arşivi</h1>
        </header>
        <form
          method="get"
          action="/arsiv"
          className="grid min-w-0 items-end gap-3 sm:grid-cols-[1fr_1fr_auto]"
        >
          <Select
            name="event"
            label="Etkinlik"
            placeholder="Tüm etkinlikler"
            defaultValue={filters.event ?? ''}
            options={archive.events.map(({ slug, name, year }) => ({
              value: slug,
              label: `${name} · ${year}`,
            }))}
          />
          <Select
            name="year"
            label="Yıl"
            placeholder="Tüm yıllar"
            defaultValue={String(filters.year ?? '')}
            options={years.map((year) => ({ value: String(year), label: String(year) }))}
          />
          <Button type="submit" variant="quiet">
            Süz
          </Button>
        </form>
        <MediaGallery items={archive.items} showEvent />
        <MediaPagination
          data={archive}
          href={(page) => {
            const next = new URLSearchParams(query);
            next.set('page', String(page));
            return '/arsiv?' + next;
          }}
        />
      </main>
    </>
  );
}
