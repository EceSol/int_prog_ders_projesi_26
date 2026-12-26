import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getJson, getPanelEvent } from '@/lib/server-api';
import type { TaskBoard } from '@/lib/workspace';
import { TeamWorkspaceLinks, WorkspaceReadError } from '../workspace-parts';
import { TaskPanel } from './task-panel';

export const metadata: Metadata = { title: 'Görevler' };

export default async function TasksPage({ params }: { params: Promise<{ eventId: string }> }) {
  const { eventId } = await params;
  const base = `/events/${eventId}/my/team/tasks`;
  const [event, result] = await Promise.all([getPanelEvent(eventId), getJson<TaskBoard>(base)]);
  if (!event) notFound();

  return (
    <div className="grid min-w-0 gap-6">
      <h1 className="text-3xl font-bold tracking-tight">Görevler</h1>
      <TeamWorkspaceLinks eventId={event.id} current="gorevler" />
      {result.kind === 'ok' ? (
        <TaskPanel base={base} board={result.data} readOnly={event.status === 'archived'} />
      ) : (
        <WorkspaceReadError kind={result.kind} />
      )}
    </div>
  );
}
