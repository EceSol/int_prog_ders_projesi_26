import { getAwards, getPanelEvent } from '@/lib/server-api';
import { notFound } from 'next/navigation';
import Link from 'next/link';
import { textLink } from '@/components/ui';
import { AwardBoard } from './award-board';

export default async function Page({ params }: { params: Promise<{ eventId: string }> }) {
  const { eventId } = await params;
  const [event, overview] = await Promise.all([getPanelEvent(eventId), getAwards(eventId)]);
  if (!event) notFound();
  return (
    <>
      {event.status !== 'draft' && (
        <Link className={textLink} href={`/etkinlik/${event.slug}/oyunlar`}>
          Oyunları, halk oylamasını ve sonuçları gör →
        </Link>
      )}
      <AwardBoard eventId={event.id} overview={overview} archived={event.status === 'archived'} />
    </>
  );
}
