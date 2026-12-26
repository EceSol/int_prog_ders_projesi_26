import { StatusBadge } from '@/components/status-badge';
import { EmptyState } from '@/components/ui';
import { resourceKindLabels, type TeamAllocation } from '@/lib/resources';
import { getJson } from '@/lib/server-api';
import { formatDateTime } from '@/lib/time';
import { WorkspaceReadError } from './workspace-parts';

export async function TeamResourceList({ eventId }: { eventId: string }) {
  const result = await getJson<TeamAllocation[]>(`/events/${eventId}/my/team/resources`);
  return (
    <section aria-labelledby="takimin-kaynaklari" className="grid min-w-0 gap-4">
      <h2 id="takimin-kaynaklari" className="text-xl font-bold">
        Takıma ayrılan kaynaklar
      </h2>
      {result.kind !== 'ok' ? (
        <WorkspaceReadError kind={result.kind} />
      ) : result.data.length === 0 ? (
        <EmptyState title="Takıma henüz kaynak ayrılmadı" />
      ) : (
        <ul className="grid min-w-0 gap-3 sm:grid-cols-2">
          {result.data.map((item) => (
            <li
              key={item.id}
              className="grid min-w-0 content-start gap-2 rounded-control border border-line bg-surface p-4"
            >
              <h3 className="font-semibold wrap-anywhere">{item.resourceName}</h3>
              <p>
                {resourceKindLabels[item.kind]} · {item.quantity} adet
              </p>
              {item.note && <p className="whitespace-pre-wrap wrap-anywhere">{item.note}</p>}
              <p>
                <StatusBadge tone={item.returnedAt ? 'good' : 'neutral'}>
                  {item.returnedAt ? 'İade edildi' : 'Açık tahsis'}
                </StatusBadge>
              </p>
              {item.returnedAt && <time dateTime={item.returnedAt}>{formatDateTime(item.returnedAt)}</time>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
