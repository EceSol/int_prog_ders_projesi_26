import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Notice, textLink } from '@/components/ui';
import { getJson, getPanelEvent } from '@/lib/server-api';
import type { SessionDetail } from '@/lib/training-types';
import { QrScreen } from './qr-screen';

export const metadata: Metadata = { title: 'QR ekranı' };

export default async function QrPage({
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
    return <Notice tone="danger">Oturum şu an yüklenemedi. Sayfayı yenileyip yeniden dene.</Notice>;
  }
  const { session } = detail.data;
  if (session.trainingId.toLowerCase() !== trainingId.toLowerCase()) notFound();

  return (
    <>
      <p>
        <Link
          href={`/panel/${event.id}/egitimler/${session.trainingId}/oturum/${session.id}`}
          className={textLink}
        >
          ← Yoklama sayfası
        </Link>
      </p>
      <h1 className="mt-4 text-center text-3xl font-bold tracking-tight wrap-anywhere">{session.title}</h1>
      <p className="mt-1 text-center text-ink-soft">{session.trainingTitle}</p>
      <div className="mt-8">
        <QrScreen eventId={event.id} sessionId={session.id} />
      </div>
    </>
  );
}
