import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Notice, textLink } from '@/components/ui';
import { formatDateTime, formatRange } from '@/lib/format';
import { getJson, getPanelEvent } from '@/lib/server-api';
import type { SessionDetail, SessionItem } from '@/lib/training-types';
import { QrControls } from './qr-controls';
import { Roster } from './roster';

export const metadata: Metadata = { title: 'Yoklama' };

export default async function SessionPage({
  params,
}: {
  params: Promise<{ eventId: string; trainingId: string; sessionId: string }>;
}) {
  const { eventId, trainingId, sessionId } = await params;
  const event = await getPanelEvent(eventId);
  if (!event) notFound();

  const detail = await getJson<SessionDetail>(
    `/events/${event.id}/attendance/sessions/${encodeURIComponent(sessionId)}`,
  );
  if (detail.kind === 'missing') notFound();
  if (detail.kind === 'error') {
    return <Notice tone="danger">Yoklama bilgisi şu an yüklenemedi. Sayfayı yenileyip yeniden dene.</Notice>;
  }
  const { session, roster } = detail.data;
  if (session.trainingId.toLowerCase() !== trainingId.toLowerCase()) notFound();

  const sessions = await getJson<SessionItem[]>(
    `/events/${event.id}/trainings/${session.trainingId}/sessions`,
  );
  const state = sessions.kind === 'ok' ? sessions.data.find((item) => item.id === session.id) : undefined;
  const writable = event.status !== 'archived';

  return (
    <>
      <p>
        <Link href={`/panel/${event.id}/egitimler/${session.trainingId}`} className={textLink}>
          ← {session.trainingTitle}
        </Link>
      </p>
      <h1 className="mt-4 text-3xl font-bold tracking-tight wrap-anywhere">{session.title}</h1>
      <p className="mt-2 text-ink-soft">
        <time dateTime={session.startsAt}>{formatDateTime(session.startsAt)}</time>
        {' · '}
        {formatRange(session.startsAt, session.endsAt)} · geç kalma payı {session.lateAfterMinutes} dakika
      </p>

      <section aria-labelledby="qr" className="mt-8">
        <h2 id="qr" className="mb-4 text-xl font-bold">
          QR ile yoklama
        </h2>
        {sessions.kind !== 'ok' || !state ? (
          <Notice tone="danger">QR durumu şu an okunamadı. Sayfayı yenile.</Notice>
        ) : (
          <QrControls
            eventId={event.id}
            trainingId={session.trainingId}
            sessionId={session.id}
            qrOpen={state.qrOpen}
            qrOpenUntil={state.qrOpenUntil ?? null}
            canChange={writable}
          />
        )}
      </section>

      <section aria-labelledby="liste" className="mt-10">
        <h2 id="liste" className="mb-4 text-xl font-bold">
          Katılımcılar
        </h2>
        <Roster eventId={event.id} sessionId={session.id} roster={roster} canChange={writable} />
      </section>
    </>
  );
}
