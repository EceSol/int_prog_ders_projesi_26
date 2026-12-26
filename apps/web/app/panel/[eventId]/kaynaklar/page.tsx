import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { StatusBadge } from '@/components/status-badge';
import { EmptyState } from '@/components/ui';
import { type MealScheduleItem, resourceKindLabels, type ResourcesView } from '@/lib/resources';
import { getJson, getPanelEvent } from '@/lib/server-api';
import { formatDateTime } from '@/lib/time';
import { WorkspaceReadError } from '../takimim/workspace-parts';
import { AllocationForm, InventoryForm, MealForm } from './resource-forms';

export const metadata: Metadata = { title: 'Kaynaklar' };

export default async function ResourcesPage({ params }: { params: Promise<{ eventId: string }> }) {
  const event = await getPanelEvent((await params).eventId);
  if (!event) notFound();
  const base = `/events/${event.id}`;
  return (
    <div className="grid min-w-0 gap-8">
      <h1 className="text-3xl font-bold tracking-tight">Kaynaklar</h1>
      {event.isAdmin || event.roles.includes('organizer') ? (
        <ManageResources base={base} editable={event.status !== 'archived'} />
      ) : (
        <MealSchedule base={base} />
      )}
    </div>
  );
}

function MealDetails({ meal }: { meal: MealScheduleItem }) {
  return (
    <>
      <h3 className="font-semibold wrap-anywhere">{meal.name}</h3>
      <time dateTime={meal.startsAt} className="text-ink-soft">
        {formatDateTime(meal.startsAt)}
      </time>
      <p className="whitespace-pre-wrap wrap-anywhere">{meal.menu}</p>
    </>
  );
}

async function MealSchedule({ base }: { base: string }) {
  const result = await getJson<MealScheduleItem[]>(base + '/meals');
  if (result.kind !== 'ok') return <WorkspaceReadError kind={result.kind} />;
  return (
    <section aria-labelledby="ikram" className="grid min-w-0 gap-4">
      <h2 id="ikram" className="text-xl font-bold">
        Yemek ve ikram
      </h2>
      {result.data.length === 0 ? (
        <EmptyState title="Henüz öğün planlanmadı" />
      ) : (
        <ul className="grid max-w-xl divide-y divide-line">
          {result.data.map((meal) => (
            <li key={meal.id} className="grid min-w-0 gap-2 py-3">
              <MealDetails meal={meal} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

async function ManageResources({ base, editable }: { base: string; editable: boolean }) {
  const result = await getJson<ResourcesView>(base + '/resources');
  if (result.kind !== 'ok') return <WorkspaceReadError kind={result.kind} />;
  const { inventory, allocations, teams, meals, suggestedHeadcount } = result.data;
  const openQuantities = new Map<string, number>();
  const hasAllocation = new Set<string>();
  for (const row of allocations) {
    hasAllocation.add(row.resourceId);
    if (!row.returnedAt)
      openQuantities.set(row.resourceId, (openQuantities.get(row.resourceId) ?? 0) + row.quantity);
  }
  return (
    <>
      <section aria-labelledby="envanter" className="grid min-w-0 gap-4">
        <h2 id="envanter" className="text-xl font-bold">
          Envanter
        </h2>
        {editable && <InventoryForm base={base} />}
        {inventory.length === 0 ? (
          <EmptyState title="Henüz kaynak eklenmedi" />
        ) : (
          <ul className="grid min-w-0 gap-3 sm:grid-cols-2">
            {inventory.map((item) => (
              <li
                key={item.id}
                className="grid min-w-0 content-start gap-2 rounded-control border border-line bg-surface p-4"
              >
                <h3 className="font-semibold wrap-anywhere">{item.name}</h3>
                <p className="text-ink-soft">
                  {resourceKindLabels[item.kind]} · {item.quantity - (openQuantities.get(item.id) ?? 0)} /{' '}
                  {item.quantity} boş
                </p>
                {item.note && <p className="whitespace-pre-wrap wrap-anywhere">{item.note}</p>}
                {editable && <InventoryForm base={base} item={item} allocated={hasAllocation.has(item.id)} />}
              </li>
            ))}
          </ul>
        )}
      </section>
      <section aria-labelledby="tahsisler" className="grid min-w-0 gap-4">
        <h2 id="tahsisler" className="text-xl font-bold">
          Takım tahsisleri
        </h2>
        {editable &&
          (inventory.length > 0 && teams.length > 0 ? (
            <AllocationForm base={base} inventory={inventory} teams={teams} />
          ) : (
            <p className="text-ink-soft">Tahsis için bir kaynak ve bir takım gerekli.</p>
          ))}
        {allocations.length === 0 ? (
          <EmptyState title="Henüz tahsis yok" />
        ) : (
          <ul className="grid min-w-0 gap-3 sm:grid-cols-2">
            {allocations.map((item) => (
              <li
                key={item.id}
                className="grid min-w-0 content-start gap-2 rounded-control border border-line bg-surface p-4"
              >
                <h3 className="font-semibold wrap-anywhere">{item.resourceName}</h3>
                <p className="wrap-anywhere">
                  {item.teamName} · {item.quantity} adet
                </p>
                {item.note && <p className="whitespace-pre-wrap wrap-anywhere">{item.note}</p>}
                <p>
                  <StatusBadge tone={item.returnedAt ? 'good' : 'neutral'}>
                    {item.returnedAt ? 'İade edildi' : 'Açık tahsis'}
                  </StatusBadge>
                </p>
                {item.returnedAt && <time dateTime={item.returnedAt}>{formatDateTime(item.returnedAt)}</time>}
                {editable && !item.returnedAt && (
                  <AllocationForm base={base} item={item} inventory={inventory} teams={teams} />
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
      <section aria-labelledby="ikram" className="grid min-w-0 gap-4">
        <h2 id="ikram" className="text-xl font-bold">
          Yemek ve ikram
        </h2>
        {editable && <MealForm base={base} suggested={suggestedHeadcount} />}
        {meals.length === 0 ? (
          <EmptyState title="Henüz öğün planlanmadı" />
        ) : (
          <ul className="grid min-w-0 gap-3 sm:grid-cols-2">
            {meals.map((meal) => (
              <li
                key={meal.id}
                className="grid min-w-0 content-start gap-2 rounded-control border border-line bg-surface p-4"
              >
                <MealDetails meal={meal} />
                <p>{meal.headcount} kişi</p>
                {meal.note && <p className="whitespace-pre-wrap wrap-anywhere">{meal.note}</p>}
                {editable && <MealForm base={base} meal={meal} suggested={suggestedHeadcount} />}
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
