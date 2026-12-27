import { mediaFeedQuerySchema } from '@gamejam/shared';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { MediaByline, MediaContent, MediaPagination } from '@/components/media-gallery';
import { TableScroll, td, th } from '@/components/data-table';
import { StatusBadge } from '@/components/status-badge';
import { Button, EmptyState, Field, Select, textLink } from '@/components/ui';
import { formatDateTime } from '@/lib/format';
import { mediaPath, type MediaOptions } from '@/lib/media';
import { getPanelEvent, getMediaFeed, getMediaOptions, getMediaReports } from '@/lib/server-api';
import type { MediaPost, Page } from '@gamejam/shared';
import type { MediaReport } from '@/lib/media';
import { EditPost, NewPost, PostInteraction, ReasonAction, RemoveMediaItem } from './post-actions';
import { ScanRefresh } from './refresh';

type Search = Record<string, string | string[] | undefined>;

const PHOTO_STATUS: Record<string, string> = {
  quarantined: 'Taranıyor',
  scan_failed: 'Tarama yeniden denenecek',
  rejected: 'Fotoğraf reddedildi',
  removed: 'Fotoğrafın saklama süresi doldu',
};

function ModerationActions({ path, post }: { path: string; post: MediaPost }) {
  const choices = post.hidden
    ? [{ value: 'restore', label: 'Geri aç' }]
    : [
        { value: 'hide', label: 'Gizle' },
        ...(post.visibility === 'public' &&
        !post.approved &&
        !post.photoStatuses.some(({ status }) => status === 'quarantined' || status === 'scan_failed')
          ? [{ value: 'approve', label: 'Yayımla' }]
          : []),
      ];
  return (
    <details className="min-w-0 rounded-control border border-line p-3">
      <summary className="cursor-pointer font-semibold">Moderasyon kararı</summary>
      <div className="mt-3">
        <ReasonAction
          path={path + '/moderate'}
          label="Kararı kaydet"
          reasonLabel="Karar gerekçesi"
          choices={choices}
        />
      </div>
    </details>
  );
}

function PostCard({
  eventId,
  post,
  manage,
  readOnly,
  moderation,
  teams,
}: {
  eventId: string;
  post: MediaPost;
  manage: boolean;
  readOnly: boolean;
  moderation: boolean;
  teams: MediaOptions['teams'];
}) {
  const path = mediaPath(eventId) + '/' + post.id;
  const audience =
    post.visibility === 'event' ? 'Etkinliğe özel' : post.approved ? 'Herkese açık' : 'Onay bekliyor';
  return (
    <article
      id={'gonderi-' + post.id}
      aria-label="Paylaşım"
      className="grid min-w-0 gap-4 rounded-control border border-line bg-surface p-4 sm:p-5"
    >
      <header className="grid min-w-0 gap-2">
        <MediaByline post={post} />
        <div className="flex flex-wrap gap-2">
          <StatusBadge tone={post.approved && !post.hidden ? 'good' : 'neutral'}>{audience}</StatusBadge>
          {post.hidden && <StatusBadge tone="bad">Gizlendi</StatusBadge>}
        </div>
      </header>
      <MediaContent post={post} eventId={eventId} showTags={false} />
      {post.photoStatuses.some(({ status }) => status in PHOTO_STATUS) && (
        <ul aria-label="Fotoğraf durumları" className="grid gap-2">
          {post.photoStatuses.map(
            ({ id, status }, index) =>
              PHOTO_STATUS[status] && (
                <li key={id} className="text-sm text-ink-soft">
                  Fotoğraf {index + 1} · {PHOTO_STATUS[status]}
                </li>
              ),
          )}
        </ul>
      )}
      {post.tags.length > 0 && (
        <p className="wrap-anywhere">Etiketlenenler · {post.tags.map(({ name }) => name).join(', ')}</p>
      )}
      {!readOnly && !moderation && post.tags.some(({ mine }) => mine) && (
        <RemoveMediaItem path={path + '/tag'} label="Etiketimi kaldır" />
      )}
      <p className="font-semibold">
        {post.likes} beğeni · {post.comments.length} yorum
      </p>
      {post.comments.length > 0 && (
        <ul aria-label="Yorumlar" className="grid gap-3">
          {post.comments.map((comment) => (
            <li key={comment.id} className="grid min-w-0 gap-2 border-t border-line pt-3">
              <p className="font-semibold wrap-anywhere">{comment.name}</p>
              <p className="whitespace-pre-wrap wrap-anywhere">{comment.body}</p>
              {!readOnly && (manage || (!moderation && comment.mine)) && (
                <details className="min-w-0">
                  <summary className="cursor-pointer font-semibold">Yorum işlemleri</summary>
                  <RemoveMediaItem path={`${path}/comments/${comment.id}`} label="Yorumu sil" />
                </details>
              )}
            </li>
          ))}
        </ul>
      )}
      {!readOnly && !moderation && !post.hidden && (post.visibility === 'event' || post.approved) && (
        <PostInteraction path={path} post={post} />
      )}
      {!readOnly && !moderation && post.mine && <EditPost path={path} post={post} teams={teams} />}
      {!readOnly && manage && <ModerationActions path={path} post={post} />}
    </article>
  );
}

function ReportTable({
  eventId,
  base,
  reports,
  readOnly,
}: {
  eventId: string;
  base: string;
  reports: Page<MediaReport>;
  readOnly: boolean;
}) {
  if (!reports.items.length) return <EmptyState title="Açık içerik bildirimi yok" />;
  return (
    <TableScroll label="Açık içerik bildirimleri">
      <table className="w-full border-collapse text-left">
        <thead>
          <tr className="border-b border-line">
            <th scope="col" className={th}>
              Bildiren
            </th>
            <th scope="col" className={th}>
              Gerekçe
            </th>
            <th scope="col" className={th}>
              Gönderi
            </th>
            {!readOnly && (
              <th scope="col" className={th}>
                İşlem
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {reports.items.map((report) => (
            <tr key={report.id} className="border-b border-line last:border-0">
              <td className={td}>
                <span className="block wrap-anywhere">{report.name}</span>
                <time className="text-sm text-ink-soft" dateTime={report.createdAt}>
                  {formatDateTime(report.createdAt)}
                </time>
              </td>
              <td className={td}>
                <p className="min-w-32 max-w-72 whitespace-pre-wrap wrap-anywhere">{report.reason}</p>
              </td>
              <td className={td}>
                {report.deleted ? (
                  'Silindi'
                ) : (
                  <Link
                    className={textLink}
                    href={`${base}?mode=moderation&postId=${report.postId}#gonderi-${report.postId}`}
                  >
                    Gönderiyi incele
                  </Link>
                )}
              </td>
              {!readOnly && (
                <td className={td}>
                  <details className="min-w-40">
                    <summary className="cursor-pointer font-semibold">Bildirimi kapat</summary>
                    <div className="mt-3">
                      <ReasonAction
                        path={`${mediaPath(eventId)}/reports/${report.id}/close`}
                        label="Bildirimi kapat"
                        reasonLabel="Kapatma gerekçesi"
                      />
                    </div>
                  </details>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </TableScroll>
  );
}

export default async function MediaPage({
  params,
  searchParams,
}: {
  params: Promise<{ eventId: string }>;
  searchParams: Promise<Search>;
}) {
  const { eventId } = await params;
  const [event, raw] = await Promise.all([getPanelEvent(eventId), searchParams]);
  if (!event) notFound();
  const moderation = raw.mode === 'moderation';
  const parsed = mediaFeedQuerySchema.safeParse({
    page: raw.page,
    album: raw.album,
    date: raw.date,
    teamId: raw.teamId,
    postId: moderation ? raw.postId : undefined,
  });
  const filters = parsed.success ? parsed.data : mediaFeedQuerySchema.parse({});
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value !== undefined) query.set(key, String(value));
  }
  const base = `/panel/${eventId}/paylasimlar`;
  const reportPageValue = typeof raw.reportsPage === 'string' ? Number(raw.reportsPage) : 1;
  const reportPage = Number.isSafeInteger(reportPageValue) && reportPageValue > 0 ? reportPageValue : 1;
  const [feed, options, reports] = await Promise.all([
    getMediaFeed(eventId, query, moderation),
    getMediaOptions(eventId),
    moderation ? getMediaReports(eventId, reportPage) : null,
  ]);
  const href = (name: string, page: number) => {
    const next = new URLSearchParams(query);
    if (moderation) next.set('mode', 'moderation');
    if (reportPage > 1) next.set('reportsPage', String(reportPage));
    next.set(name, String(page));
    return `${base}?${next}`;
  };
  const waitForScan =
    !feed.readOnly &&
    feed.items.some(({ photoStatuses }) =>
      photoStatuses.some(({ status }) => status === 'quarantined' || status === 'scan_failed'),
    );
  return (
    <div className="grid min-w-0 gap-6">
      <header className="grid gap-3">
        <h1 className="text-3xl font-bold">Paylaşımlar</h1>
        {feed.manage && (
          <nav aria-label="Paylaşım görünümleri" className="flex flex-wrap gap-x-5 gap-y-2">
            {moderation ? (
              <Link className={textLink} href={base}>
                Paylaşım akışı
              </Link>
            ) : (
              <Link className={textLink} href={base + '?mode=moderation#moderasyon'}>
                Moderasyon
              </Link>
            )}
            <Link className={textLink} href={base + '/duvar'}>
              Büyük ekran duvarı
            </Link>
          </nav>
        )}
      </header>
      {waitForScan && <ScanRefresh />}
      {!feed.readOnly && !moderation && <NewPost path={mediaPath(eventId)} options={options} />}
      {reports && (
        <section id="moderasyon" aria-labelledby="bildirimler" className="grid min-w-0 gap-4">
          <h2 id="bildirimler" className="text-2xl font-bold">
            İçerik bildirimleri
          </h2>
          <ReportTable eventId={eventId} base={base} reports={reports} readOnly={feed.readOnly} />
          <MediaPagination
            data={reports}
            href={(page) => href('reportsPage', page)}
            label="Bildirim sayfaları"
          />
        </section>
      )}
      <section aria-labelledby="akis" className="grid min-w-0 gap-4">
        <h2 id="akis" className="text-2xl font-bold">
          {moderation ? 'İncelenecek gönderiler' : 'Paylaşım akışı'}
        </h2>
        {filters.postId && (
          <Link className={textLink} href={base + '?mode=moderation'}>
            Tüm incelenecek gönderiler
          </Link>
        )}
        <form
          method="get"
          action={base}
          className="grid min-w-0 items-end gap-3 sm:grid-cols-2 xl:grid-cols-4"
        >
          {moderation && <input type="hidden" name="mode" value="moderation" />}
          <Field name="album" label="Albüm süzgeci" defaultValue={filters.album} maxLength={80} />
          <Field name="date" label="Tarih" type="date" defaultValue={filters.date} />
          <Select
            name="teamId"
            label="Takım süzgeci"
            defaultValue={filters.teamId ?? ''}
            options={options.teams.map(({ id, name }) => ({ value: id, label: name }))}
            placeholder="Tüm takımlar"
          />
          <Button type="submit" variant="quiet">
            Süz
          </Button>
        </form>
        {!feed.items.length && (
          <EmptyState title={moderation ? 'İncelenecek gönderi yok' : 'Gösterilecek paylaşım yok'} />
        )}
        {feed.items.map((post) => (
          <PostCard
            key={post.id}
            eventId={eventId}
            post={post}
            manage={feed.manage}
            readOnly={feed.readOnly}
            moderation={moderation}
            teams={options.teams}
          />
        ))}
        <MediaPagination data={feed} href={(page) => href('page', page)} />
      </section>
    </div>
  );
}
