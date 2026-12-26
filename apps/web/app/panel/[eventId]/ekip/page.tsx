import { notFound } from 'next/navigation';
import { getEventStaff, getPanelEvent } from '@/lib/server-api';
import { StaffManager } from './staff-manager';

export const metadata = { title: 'Ekip' };

export default async function StaffPage({ params }: { params: Promise<{ eventId: string }> }) {
  const { eventId } = await params;
  const event = await getPanelEvent(eventId);
  if (!event || (!event.isAdmin && !event.roles.includes('organizer'))) notFound();
  const items = await getEventStaff(event.id);

  return (
    <>
      <h1 className="text-3xl font-bold">Ekip</h1>
      <p className="mt-2 max-w-prose text-ink-soft">Bu etkinliğin ekip üyeleri ve rolleri.</p>
      <StaffManager eventId={event.id} items={items} readOnly={event.status === 'archived'} />
    </>
  );
}
