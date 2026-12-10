'use client';

import { archiveEventSchema } from '@gamejam/shared';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ConfirmButton } from '@/components/confirm-button';
import { TextArea, textLink } from '@/components/ui';
import { api, type ApiResult } from '@/lib/api';
import { EVENT_STATUS_LABELS } from '@/lib/labels';
import type { SettingsOverview } from '@/lib/server-api';
import { formatDateTime } from '@/lib/time';

/** Taslak → yayın → arşiv. Geri dönüş yoktur; her adım onay penceresinden geçer ve denetim kaydına yazılır. */
export function EventLifecycle({ overview }: { overview: SettingsOverview }) {
  const router = useRouter();
  const { event } = overview;
  const [reason, setReason] = useState('');
  const hasApplicationDates = overview.stages.some((stage) => stage.stage === 'application');
  const pageUrl = `/etkinlik/${event.slug}`;

  async function archive(): Promise<ApiResult<unknown>> {
    const parsed = archiveEventSchema.safeParse({ reason });
    if (!parsed.success) {
      const message = parsed.error.issues[0]?.message ?? 'Gerekçeyi yaz';
      return { ok: false, error: { code: 'VALIDATION_FAILED', message, fields: {} } };
    }
    return api(`/events/${event.id}/archive`, { method: 'POST', body: parsed.data });
  }

  return (
    <div className="grid max-w-2xl gap-4">
      <p>
        Durum: <strong>{EVENT_STATUS_LABELS[event.status]}</strong>
        {event.status === 'published' &&
          event.publishedAt &&
          ` · ${formatDateTime(event.publishedAt)} tarihinde yayınlandı`}
        {event.status === 'archived' &&
          event.archivedAt &&
          ` · ${formatDateTime(event.archivedAt)} tarihinde arşive alındı`}
      </p>

      {event.status === 'draft' && (
        <>
          <p className="text-ink-soft">
            Etkinlik taslakken yalnızca organizatörler görür. Yayınlanınca herkese açık listede ve{' '}
            <code>{pageUrl}</code> adresinde görünür.
          </p>
          {!hasApplicationDates && (
            <p role="status" className="rounded-control bg-surface px-4 py-3">
              Yayınlamadan önce başvuru aşamasının başlangıç ve bitiş tarihlerini gir:{' '}
              <Link href={`/panel/${event.id}/ayarlar/takvim`} className={textLink}>
                Takvim
              </Link>
            </p>
          )}
          <div className="flex flex-wrap gap-3">
            <ConfirmButton
              label="Yayınla"
              title="Etkinliği yayınla"
              confirmLabel="Yayınla"
              pendingLabel="Yayınlanıyor"
              disabled={!hasApplicationDates}
              onConfirm={() => api(`/events/${event.id}/publish`, { method: 'POST', body: {} })}
              onDone={() => router.refresh()}
            >
              <p>Etkinlik herkese açık sayfada ve listede görünür. Kısa ad bir daha değişmez.</p>
              <p className="font-semibold">Yayından taslağa dönüş yoktur.</p>
            </ConfirmButton>
            <Link
              href={`/panel/${event.id}/ayarlar/onizleme`}
              className="inline-flex min-h-11 items-center rounded-control border border-field px-5 font-semibold text-ink transition-colors duration-200 ease-calm hover:border-action hover:text-action-strong"
            >
              Ön izlemeye bak
            </Link>
          </div>
        </>
      )}

      {event.status === 'published' && (
        <>
          <p>
            Herkese açık sayfa:{' '}
            <Link href={pageUrl} className={textLink}>
              {pageUrl}
            </Link>
          </p>
          <div className="flex flex-wrap gap-3">
            <ConfirmButton
              label="Arşivle"
              tone="danger"
              title="Etkinliği arşive al"
              confirmLabel="Arşivle"
              pendingLabel="Arşivleniyor"
              onConfirm={archive}
              onDone={() => {
                setReason('');
                router.refresh();
              }}
            >
              <p>Arşivdeki etkinlik okunabilir ama değiştirilemez: başvuru, ayar ve içerik düzenlenemez.</p>
              <p className="font-semibold">Bu işlem geri alınamaz.</p>
              <TextArea
                name="archiveReason"
                label="Gerekçe"
                rows={3}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                hint="Denetim kaydına yazılır (en az 5 karakter)."
              />
            </ConfirmButton>
          </div>
        </>
      )}

      {event.status === 'archived' && (
        <p className="text-ink-soft">
          Arşivdeki etkinlik değiştirilemez. Herkese açık sayfa:{' '}
          <Link href={pageUrl} className={textLink}>
            {pageUrl}
          </Link>
        </p>
      )}
    </div>
  );
}
