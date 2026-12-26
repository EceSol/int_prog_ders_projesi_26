import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getJson, getPanelEvent } from '@/lib/server-api';
import type { Ticket } from '@/lib/workspace';
import { TicketPanel } from '../../destek/ticket-panel';
import { TeamWorkspaceLinks, WorkspaceReadError } from '../workspace-parts';

export const metadata: Metadata = { title: 'Takımın destek talepleri' };

export default async function TeamSupportPage({ params }: { params: Promise<{ eventId: string }> }) {
  const { eventId } = await params;
  const base = `/events/${eventId}/my/team/support-tickets`;
  const [event, result] = await Promise.all([getPanelEvent(eventId), getJson<Ticket[]>(base)]);
  if (!event) notFound();
  return (
    <div className="grid min-w-0 gap-6">
      <h1 className="text-3xl font-bold tracking-tight">Takımın destek talepleri</h1>
      <TeamWorkspaceLinks eventId={event.id} current="destek" />
      {result.kind === 'ok' ? (
        <TicketPanel base={base} tickets={result.data} readOnly={event.status === 'archived'} />
      ) : (
        <WorkspaceReadError kind={result.kind} />
      )}
    </div>
  );
}
