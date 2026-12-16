import { CriteriaPanel } from '../../secim/kriterler/criteria-panel';
import { getJuryOverview } from '@/lib/server-api';
export default async function Page({ params }: { params: Promise<{ eventId: string }> }) {
  const { eventId } = await params;
  const overview = await getJuryOverview(eventId);
  return <CriteriaPanel eventId={eventId} jury locked={overview.results.announced} />;
}
