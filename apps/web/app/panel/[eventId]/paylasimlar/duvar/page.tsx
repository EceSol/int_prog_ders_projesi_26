import Link from 'next/link';
import { textLink } from '@/components/ui';
import { getMediaWall } from '@/lib/server-api';
import { Wall } from './wall';

export default async function WallPage({ params }: { params: Promise<{ eventId: string }> }) {
  const { eventId } = await params;
  const posts = await getMediaWall(eventId);
  return (
    <div className="grid min-w-0 gap-5">
      <Link className={`${textLink} justify-self-start`} href={`/panel/${eventId}/paylasimlar`}>
        Paylaşımlara dön
      </Link>
      <h1 className="text-3xl font-bold">Büyük ekran duvarı</h1>
      <Wall eventId={eventId} initial={posts} />
    </div>
  );
}
