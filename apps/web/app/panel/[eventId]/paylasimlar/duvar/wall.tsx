'use client';

import type { PublicMediaPost } from '@gamejam/shared';
import { useEffect, useRef, useState } from 'react';
import { MediaByline, MediaContent } from '@/components/media-gallery';
import { Button, EmptyState, Notice } from '@/components/ui';
import { api } from '@/lib/api';
import { mediaPath } from '@/lib/media';

export function Wall({ eventId, initial }: { eventId: string; initial: PublicMediaPost[] }) {
  const [posts, setPosts] = useState(initial);
  const [currentId, setCurrentId] = useState(initial[0]?.id);
  const screen = useRef<HTMLDivElement>(null);
  const [paused, setPaused] = useState(false);
  const [error, setError] = useState<string>();
  const index = Math.max(
    0,
    posts.findIndex(({ id }) => id === currentId),
  );
  const post = posts[index];
  const nextId = posts[(index + 1) % posts.length]?.id;

  useEffect(() => {
    if (paused || !nextId || nextId === post?.id) return;
    const timer = window.setTimeout(() => setCurrentId(nextId), 9_000);
    return () => window.clearTimeout(timer);
  }, [nextId, paused, post?.id]);

  useEffect(() => {
    let active = true;
    let timer: number;
    async function refresh() {
      const result = await api<PublicMediaPost[]>(mediaPath(eventId) + '/wall');
      if (!active) return;
      if (result.ok) {
        setPosts(result.data);
        setCurrentId((id) => (result.data.some((post) => post.id === id) ? id : result.data[0]?.id));
        setError(undefined);
      } else {
        setError(result.error.message);
        if (['FORBIDDEN', 'NOT_FOUND', 'UNAUTHENTICATED'].includes(result.error.code)) setPosts([]);
      }
      timer = window.setTimeout(() => void refresh(), 24_000);
    }
    timer = window.setTimeout(() => void refresh(), 24_000);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [eventId]);

  return (
    <div
      ref={screen}
      className="grid min-w-0 content-start gap-4 bg-ground text-ink [&:fullscreen]:overflow-y-auto [&:fullscreen]:p-8 [&:fullscreen_article]:text-2xl"
    >
      <div className="flex flex-wrap items-center gap-4">
        <Button type="button" variant="quiet" onClick={() => setPaused((value) => !value)}>
          {paused ? 'Devam et' : 'Duraklat'}
        </Button>
        <Button
          type="button"
          variant="quiet"
          onClick={() => {
            if (document.fullscreenElement) void document.exitFullscreen();
            else screen.current?.requestFullscreen().catch(() => setError('Tam ekran açılamadı.'));
          }}
        >
          Tam ekran
        </Button>
        {post && (
          <p className="text-ink-soft">
            {paused ? 'Duraklatıldı · ' : ''}Gönderi {index + 1} / {posts.length}
          </p>
        )}
      </div>
      {error && <Notice tone="danger">{error}</Notice>}
      {post ? (
        <article
          key={post.id}
          className="page-enter grid min-w-0 gap-4 rounded-control border border-line bg-surface p-4 text-lg sm:p-6"
        >
          <MediaByline post={post} />
          <MediaContent post={post} wall />
        </article>
      ) : (
        <EmptyState title="Henüz onaylı herkese açık gönderi yok" />
      )}
    </div>
  );
}
