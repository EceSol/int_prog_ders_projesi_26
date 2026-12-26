import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getEvaluation, getPanelEvent } from '@/lib/server-api';
import { textLink } from '@/components/ui';
import { formatDateTime } from '@/lib/selection';
import { ScoreForm } from './score-form';
export default async function Page({
  params,
}: {
  params: Promise<{ eventId: string; evaluationId: string }>;
}) {
  const { eventId, evaluationId } = await params;
  const [event, item] = await Promise.all([getPanelEvent(eventId), getEvaluation(eventId, evaluationId)]);
  if (!event) notFound();
  const { game, version } = item;
  const reason =
    item.status === 'submitted'
      ? `${formatDateTime(item.submittedAt)} tarihinde gönderildi. Değerlendirme kilitli.`
      : !item.current
        ? 'Bu sürüm artık puanlanmıyor.'
        : event.status === 'archived' || item.announced
          ? 'Değerlendirme sona erdi.'
          : null;
  return (
    <>
      <Link className={textLink} href={`/panel/${event.id}/degerlendirme/puanlama`}>
        ← Oyunlarıma dön
      </Link>
      <article className="grid gap-3 wrap-anywhere">
        <h2 className="text-2xl font-bold">{game.title}</h2>
        <p className="text-ink-soft">
          {game.teamName} · Oyun sürümü {version.number}
        </p>
        <p className="whitespace-pre-wrap">{game.description}</p>
        {game.instructions && (
          <p className="whitespace-pre-wrap">
            <strong>Nasıl oynanır? </strong>
            {game.instructions}
          </p>
        )}
        {version.notes && <p>Sürüm notları · {version.notes}</p>}
        <div className="flex flex-wrap gap-4">
          {game.published && (
            <Link
              className={textLink}
              href={`/etkinlik/${event.slug}/oyunlar/${game.slug}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              Oyun sayfası ↗
            </Link>
          )}
          {[
            [version.downloadUrl, 'Sürümü indir'],
            [game.videoUrl, 'Tanıtım videosu'],
            [game.sourceUrl, 'Kaynak kod'],
          ].map(
            ([url, label]) =>
              url &&
              url.startsWith('https://') && (
                <a key={label} className={textLink} href={url} target="_blank" rel="noopener noreferrer">
                  {label} ↗
                </a>
              ),
          )}
        </div>
        {!game.published && version.isPlayableInBrowser && !version.downloadUrl && (
          <p>Bu sürüm henüz tarayıcıda yayımlanmadı.</p>
        )}
      </article>
      <h2 className="text-xl font-bold">Puanlama · Ölçüt sürümü {item.criteriaVersion}</h2>
      {reason ? (
        <>
          <p>{reason}</p>
          {item.criteria.map((c) => (
            <p key={c.id}>
              {c.name} · {item.scores[c.id] ?? '—'} / {c.maxScore}
            </p>
          ))}
          <p className="whitespace-pre-wrap wrap-anywhere">{item.feedback}</p>
        </>
      ) : (
        <ScoreForm key={item.id} eventId={event.id} item={item} />
      )}
    </>
  );
}
