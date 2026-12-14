import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { StatusBadge } from '@/components/status-badge';
import { buttonClass, EmptyState, Notice, textLink } from '@/components/ui';
import { dayKey, formatDay, formatRange } from '@/lib/format';
import { STAFF_ROLE_LABELS, TRAINING_STATUS_LABELS } from '@/lib/labels';
import { getJson, getPanelEvent } from '@/lib/server-api';
import type { TrainingItem } from '@/lib/training-types';
import { TrainingForm } from './training-form';

export const metadata: Metadata = { title: 'Eğitimler' };

export default async function TrainingsPage({ params }: { params: Promise<{ eventId: string }> }) {
  const event = await getPanelEvent((await params).eventId);
  if (!event) notFound();
  const canCreate = (event.roles.includes('organizer') || event.isAdmin) && event.status !== 'archived';
  const result = await getJson<TrainingItem[]>(`/events/${event.id}/trainings`);

  const days = new Map<string, TrainingItem[]>();
  if (result.kind === 'ok') {
    for (const training of result.data) {
      const key = dayKey(training.startsAt);
      days.set(key, [...(days.get(key) ?? []), training]);
    }
  }

  return (
    <>
      <h1 className="text-3xl font-bold tracking-tight">Eğitimler</h1>
      <p className="mt-2 max-w-prose text-ink-soft">
        Kampın eğitim takvimi. Bir eğitimi açınca ekibini, materyalini, yoklamasını ve sorularını görürsün.
      </p>

      {canCreate && (
        <details className="mt-6 rounded-control border border-line bg-surface p-5">
          <summary className={`${buttonClass('primary')} list-none`}>Eğitim ekle</summary>
          <div className="mt-5">
            <TrainingForm eventId={event.id} />
          </div>
        </details>
      )}

      <div className="mt-8 grid gap-8">
        {result.kind === 'error' && (
          <Notice tone="danger">Eğitimler şu an yüklenemedi. Sayfayı yenileyip yeniden dene.</Notice>
        )}
        {result.kind === 'missing' && <Notice tone="danger">Bu eğitim takvimini görme yetkin yok.</Notice>}
        {result.kind === 'ok' && result.data.length === 0 && (
          <EmptyState title="Henüz eğitim eklenmemiş">
            {canCreate
              ? 'Yukarıdaki "Eğitim ekle" düğmesiyle ilk eğitimi ekle.'
              : 'Organizatör eğitimleri ekleyince burada günlere göre görünür.'}
          </EmptyState>
        )}
        {[...days].map(([key, trainings]) => (
          <section key={key} aria-labelledby={`gun-${key}`}>
            <h2 id={`gun-${key}`} className="text-xl font-bold first-letter:uppercase">
              {formatDay(trainings[0]!.startsAt)}
            </h2>
            <ul className="mt-3 grid gap-3">
              {trainings.map((training) => (
                <li key={training.id} className="rounded-control border border-line bg-surface p-4">
                  <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
                    <Link
                      href={`/panel/${event.id}/egitimler/${training.id}`}
                      className={`${textLink} text-lg wrap-anywhere ${training.status === 'cancelled' ? 'line-through' : ''}`}
                    >
                      {training.title}
                    </Link>
                    {training.status !== 'planned' && (
                      <StatusBadge tone={training.status === 'cancelled' ? 'bad' : 'good'}>
                        {TRAINING_STATUS_LABELS[training.status]}
                      </StatusBadge>
                    )}
                  </div>
                  <p className="mt-1 text-ink-soft">
                    <time dateTime={training.startsAt}>
                      {formatRange(training.startsAt, training.endsAt)}
                    </time>
                    {training.location && <> · {training.location}</>}
                  </p>
                  {training.staff.length > 0 && (
                    <p className="mt-1 text-[0.9375rem] text-ink-soft">
                      {training.staff
                        .map((member) => `${member.name} (${STAFF_ROLE_LABELS[member.role]})`)
                        .join(', ')}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </>
  );
}
