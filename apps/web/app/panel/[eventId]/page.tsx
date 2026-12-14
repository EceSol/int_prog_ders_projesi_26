import { EVENT_ROLE_LABELS } from '@gamejam/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Run } from '@/components/run';
import { StageTimeline } from '@/components/stage-timeline';
import { EmptyState, textLink } from '@/components/ui';
import { getPanelEvent } from '@/lib/server-api';
import { describeStages } from '@/lib/stages';
import { formatDateTime } from '@/lib/time';

export const metadata: Metadata = { title: 'Bugün' };

export default async function EventTodayPage({ params }: { params: Promise<{ eventId: string }> }) {
  const event = await getPanelEvent((await params).eventId);
  if (!event) notFound();
  const roles = event.roles.map((role) => EVENT_ROLE_LABELS[role]);

  const rows = describeStages(event.stages, event.now);
  const current = rows.find((row) => row.progress === 'current');
  const next = rows.find((row) => row.progress === 'upcoming');
  const canEdit = event.isAdmin || event.roles.includes('organizer');

  return (
    <>
      <h1 className="text-3xl font-bold tracking-tight">Bugün</h1>
      <p className="mt-2 text-ink-soft">
        {roles.length > 0
          ? `Bu etkinlikteki görevin: ${roles.join(', ')}.`
          : 'Sistem yöneticisi olarak bu etkinliği görüyorsun.'}
      </p>

      <section aria-labelledby="asamalar" className="mt-10 max-w-3xl">
        <h2 id="asamalar" className="text-2xl font-bold">
          Etkinlik aşamaları
        </h2>
        {rows.length === 0 ? (
          <div className="mt-3">
            <EmptyState title="Takvim henüz girilmedi">
              {canEdit ? (
                <>
                  Aşamaların tarihlerini{' '}
                  <Link href={`/panel/${event.id}/ayarlar/takvim`} className={textLink}>
                    Ayarlar, Takvim
                  </Link>{' '}
                  bölümünden girebilirsin.
                </>
              ) : (
                'Organizatör tarihleri girince burada görünür.'
              )}
            </EmptyState>
          </div>
        ) : (
          <>
            <p className="mt-2 max-w-prose">
              {current ? (
                <>
                  Şu an <strong>{current.label}</strong> aşamasındayız; {formatDateTime(current.endsAt)}{' '}
                  tarihinde bitiyor.
                </>
              ) : next ? (
                <>
                  Şu an bir aşama sürmüyor. Sıradaki: <strong>{next.label}</strong>,{' '}
                  {formatDateTime(next.startsAt)} tarihinde başlıyor.
                </>
              ) : (
                'Bütün aşamalar tamamlandı.'
              )}
            </p>
            {/* Koşu şeridi göz için: aynı bilgi aşağıdaki tabloda tam tarih ve saatle yazılı. */}
            <div aria-hidden="true" className="sky mt-5 px-5 pt-2 pb-5 sm:px-6">
              <Run rows={rows} live tone="sky" toy={false} />
            </div>
            <div className="mt-4">
              <StageTimeline stages={event.stages} now={event.now} />
            </div>
          </>
        )}
      </section>
    </>
  );
}
