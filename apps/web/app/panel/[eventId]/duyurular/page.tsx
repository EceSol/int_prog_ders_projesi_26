import { notFound } from 'next/navigation';
import { getFeed, getPanelEvent } from '@/lib/server-api';
import { FeedView } from './feed-view';
export const metadata = { title: 'Duyurular' };
export default async function Page({ params }: { params: Promise<{ eventId: string }> }) {
  const { eventId } = await params;
  const [event, feed] = await Promise.all([getPanelEvent(eventId), getFeed(eventId)]);
  if (!event) notFound();
  return <FeedView feed={feed} eventId={event.id} published={event.status === 'published'} />;
}
