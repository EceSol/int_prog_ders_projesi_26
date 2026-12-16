import { notFound, redirect } from 'next/navigation';
import Link from 'next/link';
import { getPanelEvent, getJuryOverview } from '@/lib/server-api';
import { EmptyState, textLink } from '@/components/ui';
import { formatScore } from '@/lib/selection';
import { AssignmentForm, EvaluationAction } from './assignments';

export default async function Page({ params }: { params: Promise<{ eventId: string }> }) {
  const { eventId } = await params;
  const event = await getPanelEvent(eventId);
  if (!event) notFound();
  const base = `/panel/${event.id}/degerlendirme`;
  if (!event.isAdmin && !event.roles.includes('organizer')) {
    if (event.roles.includes('jury')) redirect(base + '/puanlama');
    notFound();
  }
  const data = await getJuryOverview(event.id);
  const locked = event.status === 'archived' || data.results.announced;
  return (
    <>
      <section className="grid gap-3">
        <h2 className="text-xl font-bold">Jüri atamaları</h2>
        <p>
          {data.games.length} oyun · {data.jurors.length} jüri üyesi · {data.counts.submitted}/
          {data.counts.assigned} değerlendirme gönderildi
        </p>
        {data.counts.notReady > 0 && (
          <p>Kesin sürümü hazır olmayan {data.counts.notReady} oyun atama bekliyor.</p>
        )}
        {locked ? (
          <p>Değerlendirmeler kapandı.</p>
        ) : !data.criteriaSet ? (
          <Link className={textLink} href={base + '/kriterler'}>
            Önce jüri ölçütlerini oluştur ve etkinleştir
          </Link>
        ) : !data.jurors.length ? (
          <EmptyState title="Henüz jüri üyesi yok">
            Etkinliğe jüri rolü olan bir üye eklenince atama yapabilirsin.
          </EmptyState>
        ) : (
          data.games.length > 0 && (
            <AssignmentForm eventId={event.id} games={data.games} jurors={data.jurors} />
          )
        )}
      </section>
      <section className="grid gap-4">
        <h2 className="text-xl font-bold">Oyun sıralaması</h2>
        {!data.games.length && <EmptyState title="Henüz kesinleşmiş oyun yok" />}
        {data.games.map((game) => (
          <article className="pixel-frame grid gap-3 bg-surface p-5 [--frame:var(--line)]" key={game.gameId}>
            <div className="flex flex-wrap justify-between gap-3">
              <h3 className="text-lg font-bold wrap-anywhere">
                {game.rank !== null && `${game.rank}. `}
                {game.title}
              </h3>
              <strong className="font-pixel text-xl">
                {game.score === null
                  ? 'Puan yok'
                  : `${formatScore(game.score)} / 100${game.tied ? ' · Eşit' : ''}`}
              </strong>
            </div>
            <p className="text-ink-soft">
              {game.teamName} · Sürüm {game.versionNumber} ·{' '}
              {game.assigned ? `${game.submitted}/${game.assigned} gönderildi` : 'Atama yok'}
            </p>
            {data.evaluations
              .filter((e) => e.gameId === game.gameId)
              .map((e) => (
                <div key={e.id} className="grid gap-2 border-t border-line pt-3">
                  <p>
                    <strong>{e.jurorName}</strong> · {e.status === 'submitted' ? 'Gönderildi' : 'Taslak'}
                  </p>
                  {e.hasFeedback && <p>Geri bildirim eklendi.</p>}
                  {!locked && <EvaluationAction key={e.status} eventId={event.id} evaluation={e} />}
                </div>
              ))}
          </article>
        ))}
      </section>
    </>
  );
}
