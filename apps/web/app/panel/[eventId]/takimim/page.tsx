import { CATEGORY_LABELS } from '@gamejam/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ColorSwatch } from '@/components/color-swatch';
import { EmptyState, textLink } from '@/components/ui';
import { getMyTeam, getPanelEvent, type MyTeam } from '@/lib/server-api';
import { ArchivedNote, DataTable, td, th } from '../kabul/_parts';
import { TeamLogo } from '../takimlar/team-logo';
import { EditDuty, LogoUpload, TeamProfileForm } from './team-parts';
import { TeamResourceList } from './resource-list';
import { TeamWorkspaceLinks } from './workspace-parts';

export const metadata: Metadata = { title: 'Takımım' };

function MemberInputs({ team, participantId }: { team: MyTeam; participantId: string }) {
  const own = team.inputs.filter((input) => input.participantId === participantId);
  if (own.length === 0) return <span className="text-ink-soft">Henüz girmedi</span>;
  return (
    <dl className="grid gap-2">
      {team.types.map((type) => {
        const values = own.filter((input) => input.typeId === type.id);
        if (values.length === 0) return null;
        return (
          <div key={type.id} className="grid gap-0.5">
            <dt className="text-[0.9375rem] text-ink-soft">{type.label}</dt>
            {values.map((input) => (
              <dd key={input.slot} className="flex items-center gap-2 wrap-anywhere">
                {type.kind === 'color' && (
                  <ColorSwatch
                    color={input.value}
                    className="size-5 shrink-0 rounded-control border border-line"
                  />
                )}
                <span className={type.kind === 'color' ? 'font-mono' : ''}>{input.value}</span>
              </dd>
            ))}
          </div>
        );
      })}
    </dl>
  );
}

export default async function MyTeamPage({ params }: { params: Promise<{ eventId: string }> }) {
  const { eventId } = await params;
  const [event, result] = await Promise.all([getPanelEvent(eventId), getMyTeam(eventId)]);
  if (!event) notFound();

  const archived = event.status === 'archived';

  return (
    <div className="grid grid-cols-1 gap-12">
      <header>
        <h1 className="text-3xl font-bold tracking-tight">Takımım</h1>
        <p className="mt-2 max-w-prose text-ink-soft">
          Takımının özel alanı: üyeler, görevler, ekip arkadaşlarının girdileri ve depo bağlantısı. Başka
          takımlar ve takımı olmayanlar burayı göremez.
        </p>
      </header>

      {archived && <ArchivedNote />}

      {result.kind === 'denied' && (
        <EmptyState title="Takım alanına erişimin yok">
          Bu alan etkinliğin aktif katılımcılarına açıktır. Etkinlikten ayrıldıysan ya da katılımın iptal
          edildiyse takımının bilgilerini göremezsin.
        </EmptyState>
      )}

      {result.kind === 'none' && (
        <EmptyState title="Henüz bir takımın yok">
          Organizatör takımları onaylayınca takımın burada görünür. Takımlar kurulduktan sonra katıldıysan
          organizatör seni bir takıma ekleyecektir.{' '}
          <Link href={`/panel/${event.id}/girdilerim`} className={textLink}>
            Bu arada girdilerini girebilirsin.
          </Link>
        </EmptyState>
      )}

      {result.kind === 'ok' && (
        <>
          <TeamWorkspaceLinks eventId={event.id} />
          <TeamResourceList eventId={event.id} />
          <section aria-labelledby="profil" className="grid grid-cols-1 gap-5">
            <h2 id="profil" className="text-xl font-bold">
              Takım profili
            </h2>
            <div className="flex flex-wrap items-start gap-5">
              <TeamLogo logo={result.team.team.logo} name={result.team.team.name} />
              <div className="min-w-0">
                <p className="text-2xl font-bold wrap-anywhere">{result.team.team.name}</p>
                {result.team.team.bio && (
                  <p className="mt-1 max-w-prose whitespace-pre-line text-ink-soft wrap-anywhere">
                    {result.team.team.bio}
                  </p>
                )}
                <p className="mt-2">
                  {result.team.team.repositoryUrl ? (
                    <a
                      href={result.team.team.repositoryUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`${textLink} wrap-anywhere`}
                    >
                      {result.team.team.repositoryUrl}
                    </a>
                  ) : (
                    <span className="text-ink-soft">GitHub deposu henüz eklenmedi.</span>
                  )}
                </p>
              </div>
            </div>
            {!archived && (
              <div className="grid max-w-2xl gap-8">
                <TeamProfileForm eventId={event.id} team={result.team.team} />
                <LogoUpload eventId={event.id} />
              </div>
            )}
          </section>

          <section aria-labelledby="uyeler" className="grid grid-cols-1 gap-4">
            <h2 id="uyeler" className="text-xl font-bold">
              Üyeler ve girdileri
            </h2>
            <DataTable label="Takım üyeleri, görevleri ve girdileri" minWidth="min-w-[44rem]">
              <thead>
                <tr>
                  <th className={th}>Üye</th>
                  <th className={th}>Görev</th>
                  <th className={th}>Girdiler</th>
                </tr>
              </thead>
              <tbody>
                {result.team.members.map((member) => (
                  <tr key={member.participantId}>
                    <th scope="row" className={`${td} font-normal`}>
                      <span className="font-semibold wrap-anywhere">
                        {member.fullName}
                        {member.participantId === result.team.me && ' (sen)'}
                      </span>
                      <span className="block text-[0.9375rem] text-ink-soft">
                        {CATEGORY_LABELS[member.category]}
                      </span>
                    </th>
                    <td className={`${td} max-w-[16rem]`}>
                      <p className="wrap-anywhere">
                        {member.duty || <span className="text-ink-soft">—</span>}
                      </p>
                      {!archived && (
                        <div className="mt-2">
                          <EditDuty
                            eventId={event.id}
                            participantId={member.participantId}
                            name={member.fullName}
                            duty={member.duty}
                          />
                        </div>
                      )}
                    </td>
                    <td className={td}>
                      <MemberInputs team={result.team} participantId={member.participantId} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </DataTable>
          </section>
        </>
      )}
    </div>
  );
}
