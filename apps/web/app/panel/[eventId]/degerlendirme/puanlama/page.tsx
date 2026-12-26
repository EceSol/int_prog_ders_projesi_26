import Link from 'next/link';
import { JURY_EVALUATION_LABELS } from '@gamejam/shared';
import { EmptyState, textLink } from '@/components/ui';
import { getMyEvaluations } from '@/lib/server-api';

export default async function Page({ params }: { params: Promise<{ eventId: string }> }) {
  const { eventId } = await params;
  const { items } = await getMyEvaluations(eventId);
  const pending = items.filter((e) => e.current && e.status === 'draft');
  return (
    <>
      <h2 className="text-xl font-bold">Değerlendireceğim oyunlar</h2>
      {items.length === 0 ? (
        <EmptyState title="Henüz sana atanmış oyun yok" />
      ) : (
        <p>{pending.length} değerlendirme gönderilmeyi bekliyor.</p>
      )}
      <ul className="grid gap-4">
        {items.map((e) => (
          <li key={e.id} className="pixel-frame grid gap-2 bg-surface p-5 [--frame:var(--line)]">
            <Link className={textLink} href={`/panel/${eventId}/degerlendirme/puanlama/${e.id}`}>
              {e.game.title} · {e.game.teamName}
            </Link>
            <p>
              Oyun sürümü {e.versionNumber} · Ölçüt sürümü {e.criteriaVersion} ·{' '}
              {JURY_EVALUATION_LABELS[e.status]}
              {!e.current && ' · Eski sürüm'}
            </p>
          </li>
        ))}
      </ul>
    </>
  );
}
