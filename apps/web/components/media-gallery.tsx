import type { Page, PublicMediaPost } from '@gamejam/shared';
import Link from 'next/link';
import { formatDateTime } from '@/lib/format';
import { mediaPath } from '@/lib/media';
import { EmptyState, textLink } from './ui';

export function MediaContent({
  post,
  eventId,
  showTags = true,
  wall = false,
}: {
  post: PublicMediaPost;
  eventId?: string;
  showTags?: boolean;
  wall?: boolean;
}) {
  const photos = eventId ? `/api${mediaPath(eventId)}/photos` : '/api/public/media/photos';
  return (
    <>
      <p className="whitespace-pre-wrap wrap-anywhere">{post.description}</p>
      {post.videoUrl && (
        <p>
          <a href={post.videoUrl} target="_blank" rel="noopener noreferrer" className={textLink}>
            Videoyu {post.videoUrl.includes('vimeo.com') ? 'Vimeo’da' : 'YouTube’da'} aç
          </a>
        </p>
      )}
      {post.photos.length > 0 && (
        <ul
          aria-label="Gönderi fotoğrafları"
          className={`grid min-w-0 gap-3 ${wall && post.photos.length > 2 ? 'sm:grid-cols-3' : post.photos.length > 1 ? 'sm:grid-cols-2' : ''}`}
        >
          {post.photos.map((photo, index) => {
            const base = `${photos}/${photo.id}`;
            const srcSet =
              photo.smallWidth < photo.width
                ? `${base}/small ${photo.smallWidth}w, ${base}/medium ${photo.width}w`
                : `${base}/medium ${photo.width}w`;
            return (
              <li key={photo.id} className="min-w-0">
                {/* Varyantlar yetkiyi her istekte denetleyen API adreslerinden gelir. */}

                <img
                  src={`${base}/medium`}
                  srcSet={srcSet}
                  sizes={wall ? '(min-width: 640px) 50vw, 100vw' : '(min-width: 640px) 450px, 90vw'}
                  width={photo.width}
                  height={photo.height}
                  loading="lazy"
                  alt={`Gönderi fotoğrafı ${index + 1}`}
                  className={`h-auto w-full rounded-control bg-ground object-contain ${wall ? (post.photos.length === 1 ? 'max-h-[65vh]' : 'max-h-[26vh]') : 'max-h-96'}`}
                />
              </li>
            );
          })}
        </ul>
      )}
      {showTags && post.tags.length > 0 && (
        <p className="wrap-anywhere">Etiketlenenler · {post.tags.map(({ name }) => name).join(', ')}</p>
      )}
    </>
  );
}

export function MediaByline({ post }: { post: PublicMediaPost }) {
  return (
    <p className="text-sm text-ink-soft wrap-anywhere">
      <strong>{post.authorName}</strong> ·{' '}
      <time dateTime={post.createdAt}>{formatDateTime(post.createdAt)}</time>
      {post.teamName && <> · {post.teamName}</>}
      {post.album && <> · {post.album}</>}
    </p>
  );
}

export function MediaGallery({
  items,
  showEvent = false,
}: {
  items: PublicMediaPost[];
  showEvent?: boolean;
}) {
  if (!items.length) return <EmptyState title="Gösterilecek paylaşım yok" />;
  return (
    <ul className="grid min-w-0 gap-6 sm:grid-cols-2">
      {items.map((post) => (
        <li
          key={post.id}
          className="pixel-frame grid min-w-0 content-start gap-3 bg-surface p-4 text-ink [--frame:var(--line)]"
        >
          {showEvent && (
            <Link className={`${textLink} wrap-anywhere`} href={`/etkinlik/${post.eventSlug}#paylasimlar`}>
              {post.eventName} {post.eventYear}
            </Link>
          )}
          <MediaByline post={post} />
          <MediaContent post={post} />
        </li>
      ))}
    </ul>
  );
}

export function MediaPagination({
  data,
  href,
  label = 'Paylaşım sayfaları',
}: {
  data: Pick<Page<unknown>, 'page' | 'pageSize' | 'total'>;
  href: (page: number) => string;
  label?: string;
}) {
  const last = Math.max(1, Math.ceil(data.total / data.pageSize));
  if (last === 1 && data.page === 1) return null;
  return (
    <nav aria-label={label} className="flex flex-wrap items-center gap-x-5 gap-y-2">
      {data.page > 1 && (
        <Link className={textLink} href={href(Math.min(data.page - 1, last))}>
          Önceki sayfa
        </Link>
      )}
      <span>
        Sayfa {data.page} / {last}
      </span>
      {data.page < last && (
        <Link className={textLink} href={href(data.page + 1)}>
          Sonraki sayfa
        </Link>
      )}
    </nav>
  );
}
