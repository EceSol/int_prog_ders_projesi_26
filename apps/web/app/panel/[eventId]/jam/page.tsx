import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Countdown } from '@/components/countdown';
import { buttonClass, EmptyState, Notice, textLink } from '@/components/ui';
import { GAME_STATUS_LABELS, JAM_PHASE_LABELS, SUBMISSION_STATE_LABELS } from '@/lib/labels';
import {
  getJamOverview,
  getJamSubmissions,
  getJamTheme,
  getPanelEvent,
  type SubmissionState,
} from '@/lib/server-api';
import { formatDateTime } from '@/lib/time';
import { ArchivedNote, Badge, DataTable, td, th } from '../kabul/_parts';
import { ExtensionForm, ScheduleForm, ThemeForm } from './jam-forms';
import { ThemeRefresh } from './theme-refresh';

export const metadata: Metadata = { title: 'Jam ve teslim' };

const STATE_TONE: Record<SubmissionState, 'plain' | 'success' | 'danger'> = {
  submitted: 'success',
  waiting: 'plain',
  late: 'danger',
};

export default async function JamPage({ params }: { params: Promise<{ eventId: string }> }) {
  const { eventId } = await params;
  const [event, jam, theme] = await Promise.all([
    getPanelEvent(eventId),
    getJamOverview(eventId),
    getJamTheme(eventId),
  ]);
  if (!event || !jam || !theme) notFound();

  const archived = event.status === 'archived';
  const submissions = jam.canManage ? await getJamSubmissions(eventId) : null;
  const deadline = jam.team?.deadline ?? jam.schedule?.submissionDeadline;

  return (
    <div className="grid grid-cols-1 gap-12">
      <header>
        <h1 className="text-3xl font-bold tracking-tight">Jam ve teslim</h1>
        <p className="mt-2 max-w-prose text-ink-soft">
          {jam.canManage
            ? 'Jam takvimini belirle, takımlara ek süre ver, teslimleri izle ve oyunları yayımla.'
            : 'Jam takvimi, takımının teslim son tarihi ve oyun kaydın.'}
        </p>
      </header>

      <section aria-labelledby="yarisma-temasi" className="grid max-w-2xl gap-4">
        <h2 id="yarisma-temasi" className="text-xl font-bold">
          Yarışma teması
        </h2>
        {!jam.canManage && !archived && !theme.revealed && (
          <ThemeRefresh eventId={eventId} revealAt={theme.revealAt} />
        )}
        {jam.canManage ? (
          jam.schedule ? (
            <ThemeForm eventId={eventId} theme={theme} readOnly={archived} />
          ) : (
            <EmptyState title="Önce jam takvimini gir">
              Teslim son tarihini belirledikten sonra temanın açıklanma zamanını planlayabilirsin.
            </EmptyState>
          )
        ) : theme.themeTitle ? (
          <div className="grid gap-2">
            <h3 className="text-lg font-bold wrap-break-word">{theme.themeTitle}</h3>
            {theme.themeDescription && (
              <p className="whitespace-pre-line wrap-break-word">{theme.themeDescription}</p>
            )}
          </div>
        ) : theme.revealAt ? (
          <Countdown
            key={theme.revealAt}
            label="Temanın açıklanmasına kalan süre"
            target={theme.revealAt}
            serverNow={theme.now}
          />
        ) : (
          <EmptyState title="Açıklanma zamanı henüz belirlenmedi">
            Organizatör açıklanma zamanını planladığında burada görünür.
          </EmptyState>
        )}
      </section>

      <section aria-labelledby="takvim" className="grid grid-cols-1 gap-4">
        <h2 id="takvim" className="text-xl font-bold">
          Takvim
        </h2>
        {!jam.schedule ? (
          <EmptyState title="Jam takvimi henüz girilmedi">
            {jam.canManage
              ? 'Aşağıdaki formdan başlangıç ve teslim son tarihini gir.'
              : 'Organizatör tarihleri girince burada görünür.'}
          </EmptyState>
        ) : (
          <>
            <dl className="grid max-w-3xl gap-x-6 gap-y-3 text-[0.9375rem] sm:grid-cols-[14rem_1fr] sm:gap-y-2">
              <div className="grid gap-0.5 sm:contents">
                <dt className="text-ink-soft">Durum</dt>
                <dd>
                  <Badge
                    tone={jam.phase === 'open' ? 'success' : jam.phase === 'closed' ? 'danger' : 'plain'}
                  >
                    {JAM_PHASE_LABELS[jam.phase]}
                  </Badge>
                </dd>
              </div>
              <div className="grid gap-0.5 sm:contents">
                <dt className="text-ink-soft">Başlangıç</dt>
                <dd>{formatDateTime(jam.schedule.startsAt)}</dd>
              </div>
              <div className="grid gap-0.5 sm:contents">
                <dt className="text-ink-soft">Teslim son tarihi</dt>
                <dd>{formatDateTime(jam.schedule.submissionDeadline)}</dd>
              </div>
              {jam.team?.extended && (
                <div className="grid gap-0.5 sm:contents">
                  <dt className="text-ink-soft">Takımının son tarihi</dt>
                  <dd className="font-semibold">{formatDateTime(jam.team.deadline)} (uzatıldı)</dd>
                </div>
              )}
            </dl>
            {jam.phase === 'open' && deadline && (
              <Countdown
                key={deadline}
                label={jam.team ? 'Takımının teslim süresi' : 'Teslime kalan süre'}
                target={deadline}
                serverNow={jam.now}
              />
            )}
            {jam.phase === 'upcoming' && (
              <Countdown
                key={jam.schedule.startsAt}
                label="Jam’in başlamasına kalan süre"
                target={jam.schedule.startsAt}
                serverNow={jam.now}
              />
            )}
            {jam.phase === 'closed' && (
              <Notice tone="danger">
                Teslim süresi doldu.
                {!jam.canManage && ' Değişiklik yapmak için organizatörden süre uzatması isteyebilirsin.'}
              </Notice>
            )}
            {jam.schedule.rules && (
              <div className="grid max-w-prose gap-2">
                <h3 className="font-bold">Jam kuralları</h3>
                <p className="whitespace-pre-line">{jam.schedule.rules}</p>
              </div>
            )}
          </>
        )}
      </section>

      {!jam.canManage && (
        <section aria-labelledby="takim" className="grid grid-cols-1 justify-items-start gap-4">
          <h2 id="takim" className="text-xl font-bold">
            Takımın ve oyunun
          </h2>
          {jam.team ? (
            <>
              <p className="max-w-prose">
                Takımın: <strong>{jam.team.name}</strong>. Oyun kaydını, ekran görüntülerini ve sürümlerini
                buradan yönetirsin; takımın bütün etkin üyeleri aynı kaydı düzenler.
              </p>
              <Link href={`/panel/${eventId}/jam/oyun`} className={buttonClass('primary')}>
                Oyun kaydı ve teslim
              </Link>
            </>
          ) : (
            <EmptyState title="Henüz bir takımın yok">
              Takımlar oluşturulunca burada takımın ve oyun kaydın görünür.
            </EmptyState>
          )}
        </section>
      )}

      {jam.canManage && (
        <>
          {archived && <ArchivedNote />}

          <section aria-labelledby="takvim-duzenle" className="grid max-w-2xl grid-cols-1 gap-4">
            <h2 id="takvim-duzenle" className="text-xl font-bold">
              Takvimi düzenle
            </h2>
            <ScheduleForm eventId={eventId} schedule={jam.schedule} readOnly={archived} />
          </section>

          <section aria-labelledby="uzatma" className="grid grid-cols-1 gap-4">
            <h2 id="uzatma" className="text-xl font-bold">
              Süre uzatma
            </h2>
            {jam.schedule ? (
              <div className="grid max-w-2xl gap-4">
                <p className="max-w-prose text-ink-soft">
                  Ek süre bir takıma ya da hepsine verilir. Verilen uzatma geri alınmaz; her kayıt
                  gerekçesiyle denetim kaydına yazılır.
                </p>
                <ExtensionForm
                  eventId={eventId}
                  teams={(submissions?.teams ?? []).map((team) => ({
                    id: team.teamId,
                    label: `${team.number}. ${team.name}`,
                  }))}
                  extensionCount={jam.extensions.length}
                  readOnly={archived}
                />
              </div>
            ) : (
              <EmptyState title="Önce takvimi gir">
                Süre uzatma, bir teslim son tarihi olunca verilir.
              </EmptyState>
            )}
            {jam.extensions.length > 0 && (
              <DataTable label="Verilen süre uzatmaları, en yenisi önce" minWidth="min-w-[44rem]">
                <thead>
                  <tr>
                    <th className={th}>Kime</th>
                    <th className={th}>Yeni son tarih</th>
                    <th className={th}>Gerekçe</th>
                    <th className={th}>Veren</th>
                  </tr>
                </thead>
                <tbody>
                  {jam.extensions.map((extension) => (
                    <tr key={extension.id}>
                      <th scope="row" className={`${td} font-semibold`}>
                        {extension.teamName ?? 'Bütün takımlar'}
                      </th>
                      <td className={td}>{formatDateTime(extension.newDeadline)}</td>
                      <td className={`${td} max-w-[20rem] wrap-anywhere`}>{extension.reason}</td>
                      <td className={td}>
                        {extension.createdByName}
                        <span className="block text-[0.9375rem] text-ink-soft">
                          {formatDateTime(extension.createdAt)}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </DataTable>
            )}
          </section>

          <section aria-labelledby="takip" className="grid grid-cols-1 gap-4">
            <h2 id="takip" className="text-xl font-bold">
              Teslim takibi
            </h2>
            {!submissions || submissions.teams.length === 0 ? (
              <EmptyState title="Henüz takım yok">
                Takımlar oluşturulunca teslim durumları burada listelenir.
              </EmptyState>
            ) : (
              <>
                <p className="max-w-prose">
                  {submissions.summary.total} takımın {submissions.summary.submitted} tanesi teslim etti,{' '}
                  {submissions.summary.waiting} tanesi bekleniyor, {submissions.summary.late} tanesi süresi
                  dolduğu halde teslim etmedi.
                </p>
                <DataTable label="Takımların teslim ve çalışma durumu" minWidth="min-w-[69rem]">
                  <thead>
                    <tr>
                      <th className={th}>Takım</th>
                      <th className={th}>Durum</th>
                      <th className={th}>Oyun</th>
                      <th className={th}>Son sürüm</th>
                      <th className={th}>Son tarih</th>
                      <th className={th}>Bitmiş görev</th>
                      <th className={th}>Son günlük</th>
                      <th className={th}>Açık destek talebi</th>
                    </tr>
                  </thead>
                  <tbody>
                    {submissions.teams.map((team) => (
                      <tr key={team.teamId}>
                        <th scope="row" className={`${td} font-normal`}>
                          <span className="font-semibold">
                            {team.number}. {team.name}
                          </span>
                          {team.repositoryUrl && (
                            <a
                              href={team.repositoryUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className={`${textLink} block`}
                            >
                              GitHub deposu
                            </a>
                          )}
                        </th>
                        <td className={td}>
                          <Badge tone={STATE_TONE[team.state]}>{SUBMISSION_STATE_LABELS[team.state]}</Badge>
                          {team.viaExtension && (
                            <span className="block text-[0.9375rem] text-ink-soft">
                              Ek süreyle teslim etti
                            </span>
                          )}
                        </td>
                        <td className={td}>
                          {team.game ? (
                            <>
                              <Link
                                href={`/panel/${eventId}/jam/oyunlar/${team.game.id}`}
                                className={textLink}
                              >
                                {team.game.title}
                              </Link>
                              <span className="block text-[0.9375rem] text-ink-soft">
                                {GAME_STATUS_LABELS[team.game.status]}
                                {team.finalVersion !== null && ` · kesin sürüm ${team.finalVersion}`}
                                {team.publishedVersion !== null && ` · yayında ${team.publishedVersion}`}
                              </span>
                            </>
                          ) : (
                            <span className="text-ink-soft">Oyun kaydı yok</span>
                          )}
                        </td>
                        <td className={td}>
                          {team.latest ? (
                            <>
                              Sürüm {team.latest.version}
                              <span className="block text-[0.9375rem] text-ink-soft">
                                {formatDateTime(team.latest.submittedAt)}
                              </span>
                            </>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td className={td}>
                          {team.deadline ? formatDateTime(team.deadline) : '—'}
                          {team.extended && (
                            <span className="block text-[0.9375rem] text-ink-soft">Uzatıldı</span>
                          )}
                        </td>
                        <td className={td}>
                          {team.tasks.done} / {team.tasks.total}
                        </td>
                        <td className={td}>
                          <Link
                            href={`/panel/${eventId}/takimim/gunluk?takim=${team.teamId}`}
                            className={textLink}
                          >
                            {team.latestDevlogAt ? formatDateTime(team.latestDevlogAt) : 'Günlüğü aç'}
                          </Link>
                        </td>
                        <td className={td}>{team.openTickets}</td>
                      </tr>
                    ))}
                  </tbody>
                </DataTable>
              </>
            )}
          </section>
        </>
      )}
    </div>
  );
}
