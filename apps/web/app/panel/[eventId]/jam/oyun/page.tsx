import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Countdown } from '@/components/countdown';
import { EmptyState, Notice, textLink } from '@/components/ui';
import { GAME_STATUS_LABELS, JAM_PHASE_LABELS } from '@/lib/labels';
import { getPanelEvent, getTeamGame } from '@/lib/server-api';
import { formatDateTime } from '@/lib/time';
import { ArchivedNote, Badge } from '../../kabul/_parts';
import { GameForm } from './game-form';
import { Screenshots } from './screenshots';
import { Versions } from './versions';

export const metadata: Metadata = { title: 'Oyun kaydı ve teslim' };

export default async function TeamGamePage({ params }: { params: Promise<{ eventId: string }> }) {
  const { eventId } = await params;
  const [event, data] = await Promise.all([getPanelEvent(eventId), getTeamGame(eventId)]);
  if (!event || !data) notFound();

  const archived = event.status === 'archived';
  const { team, game, phase } = data;
  // Arşivde hiçbir şey değişmez; son tarihten sonra takım yazamaz (API de reddeder).
  const canEdit = data.can.edit && !archived;
  const canSubmit = data.can.submit && !archived && game !== null;

  return (
    <div className="grid grid-cols-1 gap-12">
      <header>
        <p className="text-[0.9375rem] font-semibold">
          <Link href={`/panel/${eventId}/jam`} className={textLink}>
            Jam ve teslim
          </Link>
        </p>
        <h1 className="mt-1 text-3xl font-bold tracking-tight">Oyun kaydı ve teslim</h1>
        {team && (
          <p className="mt-2 max-w-prose text-ink-soft">
            Takımın: <strong className="text-ink">{team.name}</strong>. Takımın bütün etkin üyeleri aynı kaydı
            düzenler; takımdan ayrılan kişi bir sonraki işlemde yetkisini kaybeder.
          </p>
        )}
      </header>

      {!team ? (
        <EmptyState title="Henüz bir takımın yok">
          Takımlar oluşturulunca oyun kaydını buradan yönetirsin. Takımdan ayrıldıysan bu sayfa kapanır.
        </EmptyState>
      ) : phase === 'unset' ? (
        <EmptyState title="Jam takvimi henüz girilmedi">
          Organizatör teslim tarihlerini girince oyun kaydını buradan oluşturabilirsin.
        </EmptyState>
      ) : (
        <>
          <section aria-labelledby="durum" className="grid grid-cols-1 gap-4">
            <h2 id="durum" className="text-xl font-bold">
              Teslim durumu
            </h2>
            <p>
              <Badge tone={phase === 'open' ? 'success' : phase === 'closed' ? 'danger' : 'plain'}>
                {JAM_PHASE_LABELS[phase]}
              </Badge>
            </p>
            {phase === 'upcoming' && data.schedule && (
              <>
                <Countdown
                  key={data.schedule.startsAt}
                  label="Jam’in başlamasına kalan süre"
                  target={data.schedule.startsAt}
                  serverNow={data.now}
                />
                <p className="max-w-prose text-ink-soft">
                  Sürüm teslimi {formatDateTime(data.schedule.startsAt)} tarihinde açılır. O zamana kadar oyun
                  kaydını hazırlayabilirsin.
                </p>
              </>
            )}
            {phase === 'open' && team.deadline && (
              <>
                <Countdown
                  key={team.deadline}
                  label="Takımının teslim süresi"
                  target={team.deadline}
                  serverNow={data.now}
                />
                <p className="text-ink-soft">
                  Son tarih: {formatDateTime(team.deadline)}
                  {team.extended && ' (organizatör takımına ek süre verdi)'}. Son tarihten sonra değişiklik
                  yapamazsın. Yüklediğin zip’in teslim anı, dosyanın sunucuya ulaştığı andır; tarama sonradan
                  bitse de geç sayılmaz.
                </p>
              </>
            )}
            {phase === 'closed' && (
              <Notice tone="danger">
                Teslim süresi {team.deadline ? `${formatDateTime(team.deadline)} tarihinde ` : ''}doldu; artık
                değişiklik yapılamıyor. Ek süre için organizatörle iletişime geç.
              </Notice>
            )}
            {archived && <ArchivedNote />}
          </section>

          <section aria-labelledby="kayit" className="grid max-w-2xl grid-cols-1 gap-4">
            <h2 id="kayit" className="text-xl font-bold">
              Oyun kaydı
            </h2>
            {game && (
              <p className="text-ink-soft">
                Durum: <strong className="text-ink">{GAME_STATUS_LABELS[game.status]}</strong>. Oyun herkese
                açık sayfada ancak organizatör yayımlayınca görünür.
              </p>
            )}
            <GameForm eventId={eventId} game={game} readOnly={!canEdit} />
          </section>

          {game ? (
            <>
              <section aria-labelledby="gorseller" className="grid grid-cols-1 gap-4">
                <h2 id="gorseller" className="text-xl font-bold">
                  Ekran görüntüleri
                </h2>
                <Screenshots
                  eventId={eventId}
                  screenshots={game.screenshots}
                  max={data.limits.maxScreenshots}
                  canEdit={canEdit}
                />
              </section>

              <section aria-labelledby="surumler" className="grid grid-cols-1 gap-4">
                <h2 id="surumler" className="text-xl font-bold">
                  Sürümler
                </h2>
                <Versions
                  eventId={eventId}
                  versions={game.versions}
                  canSubmit={canSubmit}
                  canEdit={canEdit}
                  maxBuildBytes={data.limits.maxBuildBytes}
                  maxVersions={data.limits.maxVersions}
                />
              </section>
            </>
          ) : (
            <EmptyState title="Görseller ve sürümler için önce oyun kaydını oluştur">
              Oyunun adını yazıp kaydet; ekran görüntüleri ve sürüm teslimi bundan sonra açılır.
            </EmptyState>
          )}
        </>
      )}
    </div>
  );
}
