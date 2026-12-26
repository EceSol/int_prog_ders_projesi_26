import { TASK_STATUSES } from '@gamejam/shared';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { StatusBadge } from '@/components/status-badge';
import { taskStatusLabels } from '@/components/task-status-field';
import { EmptyState } from '@/components/ui';
import type { OrganizerTaskView } from '@/lib/resources';
import { getJson, getPanelEvent } from '@/lib/server-api';
import { formatDateTime } from '@/lib/time';
import { WorkspaceReadError } from '../takimim/workspace-parts';
import { OrganizerTaskForm } from './task-form';

export const metadata: Metadata = { title: 'Görev dağılımı' };

export default async function OrganizerTasksPage({ params }: { params: Promise<{ eventId: string }> }) {
  const event = await getPanelEvent((await params).eventId);
  if (!event) notFound();
  const base = `/events/${event.id}/organizer-tasks`;
  const result = await getJson<OrganizerTaskView>(base);
  const editable = event.status !== 'archived';
  return (
    <div className="grid min-w-0 gap-8">
      <h1 className="text-3xl font-bold tracking-tight">Görev dağılımı</h1>
      {result.kind !== 'ok' ? (
        <WorkspaceReadError kind={result.kind} />
      ) : (
        <>
          {editable && <OrganizerTaskForm base={base} organizers={result.data.organizers} />}
          {result.data.items.length === 0 ? (
            <EmptyState title="Henüz görev yok" />
          ) : (
            <div className="grid min-w-0 grid-cols-1 items-start gap-4 xl:grid-cols-3">
              {TASK_STATUSES.map((status) => (
                <section key={status} aria-labelledby={`gorev-${status}`} className="grid min-w-0 gap-3">
                  <h2 id={`gorev-${status}`} className="text-xl font-bold">
                    {taskStatusLabels[status]}
                  </h2>
                  <ul className="grid gap-3">
                    {result.data.items
                      .filter((task) => task.status === status)
                      .map((task) => (
                        <li
                          key={task.id}
                          className="grid min-w-0 gap-3 rounded-control border border-line bg-surface p-4"
                        >
                          <h3 className="font-bold wrap-anywhere">{task.title}</h3>
                          {task.description && (
                            <p className="whitespace-pre-wrap wrap-anywhere">{task.description}</p>
                          )}
                          <p className="text-ink-soft wrap-anywhere">{task.assignee ?? 'Atanmamış'}</p>
                          <p>
                            Son tarih <time dateTime={task.dueAt}>{formatDateTime(task.dueAt)}</time>
                          </p>
                          {task.overdue && (
                            <p>
                              <StatusBadge tone="bad">Süresi geçti</StatusBadge>
                            </p>
                          )}
                          {editable && (
                            <OrganizerTaskForm base={base} organizers={result.data.organizers} task={task} />
                          )}
                        </li>
                      ))}
                  </ul>
                </section>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
