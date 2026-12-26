import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getJson, getPanelEvent } from '@/lib/server-api';
import type { Ticket } from '@/lib/workspace';
import { WorkspaceReadError } from '../takimim/workspace-parts';
import { TicketPanel } from './ticket-panel';

export const metadata: Metadata = { title: 'Destek talepleri' };

export default async function StaffSupportPage({ params }: { params: Promise<{ eventId: string }> }) {
  const { eventId } = await params;
  const base = `/events/${eventId}/support-tickets`;
  const [event, result] = await Promise.all([getPanelEvent(eventId), getJson<Ticket[]>(base)]);
  if (!event) notFound();
  return (
    <div className="grid min-w-0 gap-6">
      <h1 className="text-3xl font-bold tracking-tight">Destek talepleri</h1>
      {result.kind === 'ok' ? (
        <TicketPanel base={base} tickets={result.data} staff readOnly={event.status === 'archived'} />
      ) : (
        <WorkspaceReadError kind={result.kind} />
      )}
    </div>
  );
}
