import { CATEGORY_LABELS } from '@gamejam/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { EmptyState, Notice, textLink } from '@/components/ui';
import { GAME_STATUS_LABELS, GAME_VERSION_STATUS_LABELS } from '@/lib/labels';
import { getOrganizerGame, getPanelEvent } from '@/lib/server-api';
import { formatDateTime } from '@/lib/time';
import { ArchivedNote, Badge, DataTable, td, th } from '../../../kabul/_parts';
import { PublishVersion, UnpublishGame } from './game-actions';

export const metadata: Metadata = { title: 'Oyun ayrıntısı' };

const TONE = { processing: 'plain', ready: 'success', invalid: 'danger' } as const;

export default async function OrganizerGamePage({
  params,
}: {
  params: Promise<{ eventId: string; gameId: string }>;
}) {
  const { eventId, gameId } = await params;
  const [event, data] = await Promise.all([getPanelEvent(eventId), getOrganizerGame(eventId, gameId)]);
  if (!event || !data) notFound();

  const { game, team } = data;
  const archived = event.status === 'archived';
  // Yayın yalnızca yayındaki etkinlikte açılır (API de aynı kuralı uygular).
  const canPublish = event.status === 'published';
  const published = game.status === 'published';

  return (
    <div className="grid grid-cols-1 gap-12">
      <header>
        <p className="text-[0.9375rem] font-semibold">
          <Link href={`/panel/${eventId}/jam`} className={textLink}>
            Jam ve teslim
          </Link>
        </p>
        <h1 className="mt-1 text-3xl font-bold tracking-tight wrap-anywhere">{game.title}</h1>
        <p className="mt-2 flex flex-wrap items-center gap-3 text-ink-soft">
          {team && (
            <span>
              {team.number}. {team.name}
            </span>
          )}
          <Badge tone={published ? 'success' : 'plain'}>{GAME_STATUS_LABELS[game.status]}</Badge>
          {data.deadline && <span>Takımın son tarihi: {formatDateTime(data.deadline)}</span>}
        </p>
      </header>

      {archived && <ArchivedNote />}

      <section aria-labelledby="kayit" className="grid grid-cols-1 gap-4">
        <h2 id="kayit" className="text-xl font-bold">
          Oyun kaydı
        </h2>
        <dl className="grid max-w-3xl gap-x-6 gap-y-3 text-[0.9375rem] sm:grid-cols-[12rem_1fr] sm:gap-y-2">
          {[
            ['Açıklama', game.description],
            ['Nasıl oynanır', game.instructions],
            ['Tür', game.genre],
            ['Motor', game.engine],
            ['Teknolojiler', game.technologies.join(', ')],
          ].map(([term, value]) => (
            <div key={term} className="grid gap-0.5 sm:contents">
              <dt className="text-ink-soft">{term}</dt>
              <dd className="whitespace-pre-line wrap-anywhere">{value || '—'}</dd>
            </div>
          ))}
          <div className="grid gap-0.5 sm:contents">
            <dt className="text-ink-soft">Bağlantılar</dt>
            <dd className="grid gap-1">
              {game.videoUrl && (
                <a href={game.videoUrl} target="_blank" rel="noopener noreferrer" className={textLink}>
                  Tanıtım videosu
                </a>
              )}
              {game.sourceUrl && (
                <a href={game.sourceUrl} target="_blank" rel="noopener noreferrer" className={textLink}>
                  Kaynak kod
                </a>
              )}
              {!game.videoUrl && !game.sourceUrl && '—'}
            </dd>
          </div>
          <div className="grid gap-0.5 sm:contents">
            <dt className="text-ink-soft">Takım</dt>
            <dd>
              {game.members.length === 0
                ? '—'
                : game.members
                    .map((member) => `${member.name} (${CATEGORY_LABELS[member.category]})`)
                    .join(', ')}
            </dd>
          </div>
        </dl>
        {published && (
          <p>
            <Link href={`/etkinlik/${event.slug}/oyunlar/${game.slug}`} className={textLink}>
              Herkese açık oyun sayfası
            </Link>
          </p>
        )}
      </section>

      <section aria-labelledby="gorseller" className="grid grid-cols-1 gap-4">
        <h2 id="gorseller" className="text-xl font-bold">
          Ekran görüntüleri
        </h2>
        {game.screenshots.length === 0 ? (
          <EmptyState title="Ekran görüntüsü eklenmemiş" />
        ) : (
          <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {game.screenshots.map((shot, index) => (
              <li key={shot.fileId} className="rounded-control border border-line p-3">
                {shot.status === 'clean' ? (
                  <img
                    src={`/api/files/${shot.fileId}`}
                    alt={`Ekran görüntüsü ${index + 1}`}
                    className="aspect-video w-full rounded-control bg-ground object-contain"
                  />
                ) : (
                  <p className="flex aspect-video items-center justify-center rounded-control bg-ground px-3 text-center text-ink-soft">
                    Güvenlik taramasından geçmedi
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="surumler" className="grid grid-cols-1 gap-4">
        <h2 id="surumler" className="text-xl font-bold">
          Sürümler ve yayın
        </h2>
        <p className="max-w-prose text-ink-soft">
          Yayımlanacak sürümü sen seçersin; takım oyunu kendi başına yayımlayamaz. Yalnızca hazır sürüm
          yayımlanır.
        </p>
        {!canPublish && !archived && (
          <Notice tone="danger">Etkinlik yayında değilken oyunlar herkese açılmaz.</Notice>
        )}
        {published && !archived && (
          <div>
            <UnpublishGame eventId={eventId} gameId={game.id} />
          </div>
        )}
        {game.versions.length === 0 ? (
          <EmptyState title="Takım henüz sürüm teslim etmedi" />
        ) : (
          <DataTable label="Teslim edilen sürümler, en yenisi önce" minWidth="min-w-[52rem]">
            <thead>
              <tr>
                <th className={th}>Sürüm</th>
                <th className={th}>Tür</th>
                <th className={th}>Durum</th>
                <th className={th}>Teslim</th>
                <th className={th}>
                  <span className="sr-only">İşlem</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {game.versions.map((version) => (
                <tr key={version.id}>
                  <th scope="row" className={`${td} font-normal`}>
                    <span className="font-semibold">Sürüm {version.version}</span>
                    {version.isFinal && (
                      <span className="block text-[0.9375rem] font-semibold">Takımın kesin sürümü</span>
                    )}
                    {version.isPublished && (
                      <span className="block text-[0.9375rem] text-ink-soft">Yayında</span>
                    )}
                  </th>
                  <td className={td}>
                    {version.kind === 'html5' ? 'HTML5 zip' : 'İndirme bağlantısı'}
                    {version.downloadUrl && (
                      <a
                        href={version.downloadUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={`${textLink} block max-w-[16rem] text-[0.9375rem] wrap-anywhere`}
                      >
                        Bağlantıyı aç
                      </a>
                    )}
                    {version.notes && (
                      <span className="block max-w-[16rem] text-[0.9375rem] text-ink-soft wrap-anywhere">
                        {version.notes}
                      </span>
                    )}
                  </td>
                  <td className={td}>
                    <Badge tone={TONE[version.status]}>{GAME_VERSION_STATUS_LABELS[version.status]}</Badge>
                    {version.statusDetail && (
                      <span className="block max-w-[18rem] text-[0.9375rem] text-danger wrap-anywhere">
                        {version.statusDetail}
                      </span>
                    )}
                  </td>
                  <td className={td}>
                    {formatDateTime(version.submittedAt)}
                    <span className="block text-[0.9375rem] text-ink-soft">{version.submittedByName}</span>
                  </td>
                  <td className={td}>
                    {canPublish && version.status === 'ready' && !version.isPublished && (
                      <PublishVersion
                        eventId={eventId}
                        gameId={game.id}
                        versionId={version.id}
                        version={version.version}
                        replacing={published}
                      />
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </DataTable>
        )}
      </section>
    </div>
  );
}
