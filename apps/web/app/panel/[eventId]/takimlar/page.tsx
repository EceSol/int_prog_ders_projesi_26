import { CATEGORY_LABELS, type Category } from '@gamejam/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { EmptyState, Notice, textLink } from '@/components/ui';
import { getPanelEvent, getTeamsOverview, type TeamsOverview } from '@/lib/server-api';
import { formatDateTime } from '@/lib/time';
import { ArchivedNote, Badge, DataTable, td, th } from '../kabul/_parts';
import { ApproveTeams, CreatePreview, MoveMember } from './team-actions';
import { TeamLogo } from './team-logo';

export const metadata: Metadata = { title: 'Takımlar' };

const GENERATION: Record<TeamsOverview['generations'][number]['status'], string> = {
  preview: 'Önizleme',
  approved: 'Onaylandı',
  discarded: 'Geçersiz kılındı',
};

const shortText = (short: { programmers: number; designers: number }) =>
  [
    short.programmers > 0 && `${short.programmers} programcı`,
    short.designers > 0 && `${short.designers} tasarımcı`,
  ]
    .filter(Boolean)
    .join(', ');

const counts = (programmers: number, designers: number) => `${programmers} programcı, ${designers} tasarımcı`;

function Person({ name, category }: { name: string; category: Category }) {
  return (
    <>
      <span className="font-semibold wrap-anywhere">{name}</span>
      <span className="block text-[0.9375rem] text-ink-soft">{CATEGORY_LABELS[category]}</span>
    </>
  );
}

export default async function TeamsPage({ params }: { params: Promise<{ eventId: string }> }) {
  const { eventId } = await params;
  const [event, overview] = await Promise.all([getPanelEvent(eventId), getTeamsOverview(eventId)]);
  if (!event || !overview) notFound();

  const archived = event.status === 'archived';
  const canAct = !archived;
  const { rules, roster, feasibility, preview } = overview;
  const teamOptions = overview.teams.map((team) => ({ id: team.id, name: team.name }));

  return (
    <div className="grid grid-cols-1 gap-12">
      <header>
        <h1 className="text-3xl font-bold tracking-tight">Takımlar</h1>
        <p className="mt-2 max-w-prose text-ink-soft">
          Aktif katılımcılardan kurala uygun takımlar kur: önce önizle, beğenmezsen yeniden oluştur, sonra
          onayla.
        </p>
      </header>

      {archived && <ArchivedNote />}

      <section aria-labelledby="kural" className="grid grid-cols-1 gap-4">
        <h2 id="kural" className="text-xl font-bold">
          Kural ve kadro
        </h2>
        <dl className="grid max-w-3xl gap-x-6 gap-y-3 text-[0.9375rem] sm:grid-cols-[14rem_1fr] sm:gap-y-2">
          <div className="grid gap-0.5 sm:contents">
            <dt className="text-ink-soft">Takım kuralı</dt>
            <dd>
              {rules.teamCount} takım; her takımda en az {rules.programmersPerTeam} programcı ve{' '}
              {rules.designersPerTeam} tasarımcı
            </dd>
          </div>
          <div className="grid gap-0.5 sm:contents">
            <dt className="text-ink-soft">Gereken kadro</dt>
            <dd>{counts(feasibility.requiredProgrammers, feasibility.requiredDesigners)}</dd>
          </div>
          <div className="grid gap-0.5 sm:contents">
            <dt className="text-ink-soft">Aktif katılımcı</dt>
            <dd>
              {roster.total} kişi ({counts(roster.programmers, roster.designers)})
            </dd>
          </div>
        </dl>
        {!overview.approved && (
          <p>
            <Link href={`/panel/${event.id}/ayarlar/kurallar`} className={textLink}>
              Kuralları Ayarlar, Kurallar bölümünden değiştir
            </Link>
          </p>
        )}
        {!feasibility.feasible && !overview.approved && (
          <Notice tone="danger">
            <p className="font-semibold">Takımlar şu an kurulamaz.</p>
            <ul className="mt-1 list-disc pl-5">
              {feasibility.problems.map((problem) => (
                <li key={problem}>{problem}</li>
              ))}
            </ul>
          </Notice>
        )}
      </section>

      {!overview.approved && (
        <section aria-labelledby="onizleme" className="grid grid-cols-1 gap-4">
          <h2 id="onizleme" className="text-xl font-bold">
            Önizleme
          </h2>
          {preview ? (
            <>
              <p className="max-w-prose">
                Sürüm {preview.version}, {formatDateTime(preview.createdAt)} tarihinde oluşturuldu. Tohum:{' '}
                <span className="font-mono">{preview.seed}</span> (aynı kadro ve aynı tohum hep aynı dağılımı
                verir).
              </p>
              {preview.stale && <Notice tone="danger">{preview.stale}</Notice>}
              <DataTable label="Önizlenen takımlar" minWidth="min-w-[36rem]">
                <thead>
                  <tr>
                    <th className={th}>Takım</th>
                    <th className={th}>Üyeler</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.teams.map((team) => (
                    <tr key={team.number}>
                      <th scope="row" className={`${td} font-normal`}>
                        <span className="font-semibold">Takım {team.number}</span>
                        <span className="block text-[0.9375rem] text-ink-soft">
                          {counts(team.programmers, team.designers)}
                        </span>
                      </th>
                      <td className={td}>
                        <ul className="grid gap-2">
                          {team.members.map((member) => (
                            <li key={member.participantId}>
                              <Person name={member.fullName} category={member.category} />
                            </li>
                          ))}
                        </ul>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </DataTable>
              {canAct && (
                <div className="flex flex-wrap items-start gap-3">
                  <ApproveTeams
                    eventId={event.id}
                    generationId={preview.id}
                    disabled={preview.stale !== null || !feasibility.feasible}
                  />
                  <CreatePreview eventId={event.id} regenerate disabled={!feasibility.feasible} />
                </div>
              )}
            </>
          ) : (
            <>
              <EmptyState title="Henüz önizleme yok">
                {feasibility.feasible
                  ? 'Önizleme oluşturunca takımlar burada görünür; onaylamadan hiçbir şey kesinleşmez.'
                  : 'Kadro kurala uygun olunca önizleme oluşturabilirsin.'}
              </EmptyState>
              {canAct && (
                <CreatePreview eventId={event.id} regenerate={false} disabled={!feasibility.feasible} />
              )}
            </>
          )}
        </section>
      )}

      {overview.approved && (
        <section aria-labelledby="takim-listesi" className="grid grid-cols-1 gap-4">
          <h2 id="takim-listesi" className="text-xl font-bold">
            Takımlar
          </h2>
          <DataTable label="Takımlar ve üyeleri" minWidth="min-w-[48rem]">
            <thead>
              <tr>
                <th className={th}>Takım</th>
                <th className={th}>Üyeler</th>
              </tr>
            </thead>
            <tbody>
              {overview.teams.map((team) => {
                const short = shortText(team.short);
                return (
                  <tr key={team.id}>
                    <th scope="row" className={`${td} w-64 font-normal`}>
                      <span className="font-semibold wrap-anywhere">{team.name}</span>
                      <span className="block text-[0.9375rem] text-ink-soft">
                        {counts(team.programmers, team.designers)}
                      </span>
                      {short && (
                        <span className="mt-1 block">
                          <Badge tone="danger">Kuralın altında: {short} eksik</Badge>
                        </span>
                      )}
                      <span className="mt-2 block">
                        <TeamLogo logo={team.logo} name={team.name} />
                      </span>
                    </th>
                    <td className={td}>
                      {team.members.length === 0 ? (
                        <span className="text-ink-soft">Üye yok</span>
                      ) : (
                        <ul className="grid gap-3">
                          {team.members.map((member) => (
                            <li
                              key={member.participantId}
                              className="flex flex-wrap items-start gap-x-4 gap-y-2"
                            >
                              <div className="min-w-0 flex-1">
                                <Person name={member.fullName} category={member.category} />
                                {member.duty && (
                                  <span className="block text-[0.9375rem] text-ink-soft wrap-anywhere">
                                    Görev: {member.duty}
                                  </span>
                                )}
                              </div>
                              {canAct && (
                                <MoveMember
                                  eventId={event.id}
                                  participantId={member.participantId}
                                  name={member.fullName}
                                  currentTeamId={team.id}
                                  teams={teamOptions}
                                  label="Taşı"
                                />
                              )}
                            </li>
                          ))}
                        </ul>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </DataTable>
        </section>
      )}

      {overview.approved && (
        <section aria-labelledby="takimsiz" className="grid grid-cols-1 gap-4">
          <h2 id="takimsiz" className="text-xl font-bold">
            Takımı olmayanlar
          </h2>
          {overview.unassigned.length === 0 ? (
            <EmptyState title="Takımsız kimse yok">
              Takımlar kurulduktan sonra katılan ya da takımdan ayrılan kişiler burada görünür; buradan bir
              takıma eklersin.
            </EmptyState>
          ) : (
            <DataTable label="Takımı olmayan katılımcılar" minWidth="min-w-[28rem]">
              <thead>
                <tr>
                  <th className={th}>Kişi</th>
                  <th className={th}>
                    <span className="sr-only">İşlem</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {overview.unassigned.map((person) => (
                  <tr key={person.participantId}>
                    <th scope="row" className={`${td} font-normal`}>
                      <Person name={person.fullName} category={person.category} />
                    </th>
                    <td className={td}>
                      {canAct && (
                        <MoveMember
                          eventId={event.id}
                          participantId={person.participantId}
                          name={person.fullName}
                          currentTeamId={null}
                          teams={teamOptions}
                          label="Takıma ekle"
                        />
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </DataTable>
          )}
        </section>
      )}

      <section aria-labelledby="surumler" className="grid grid-cols-1 gap-4">
        <h2 id="surumler" className="text-xl font-bold">
          Önizleme geçmişi
        </h2>
        {overview.generations.length === 0 ? (
          <EmptyState title="Henüz önizleme oluşturulmadı">Oluşturulan her önizleme burada kalır.</EmptyState>
        ) : (
          <DataTable label="Önizleme sürümleri, en yenisi önce" minWidth="min-w-[40rem]">
            <thead>
              <tr>
                <th className={th}>Sürüm</th>
                <th className={th}>Durum</th>
                <th className={th}>Oluşturan</th>
                <th className={th}>Tohum</th>
              </tr>
            </thead>
            <tbody>
              {overview.generations.map((generation) => (
                <tr key={generation.id}>
                  <th scope="row" className={`${td} font-normal`}>
                    <span className="font-semibold">Sürüm {generation.version}</span>
                    <span className="block text-[0.9375rem] text-ink-soft">
                      {formatDateTime(generation.createdAt)}
                    </span>
                  </th>
                  <td className={td}>
                    <Badge tone={generation.status === 'approved' ? 'success' : 'plain'}>
                      {GENERATION[generation.status]}
                    </Badge>
                    {generation.approvedAt && (
                      <span className="block text-[0.9375rem] text-ink-soft">
                        {formatDateTime(generation.approvedAt)}
                      </span>
                    )}
                  </td>
                  <td className={td}>{generation.createdByName}</td>
                  <td className={`${td} font-mono`}>{generation.seed}</td>
                </tr>
              ))}
            </tbody>
          </DataTable>
        )}
      </section>

      <section aria-labelledby="degisiklikler" className="grid grid-cols-1 gap-4">
        <h2 id="degisiklikler" className="text-xl font-bold">
          Takım değişiklikleri
        </h2>
        {overview.changes.length === 0 ? (
          <EmptyState title="Henüz değişiklik yok">
            Elle taşınan ya da etkinlikten ayrılan her üye gerekçesiyle burada listelenir.
          </EmptyState>
        ) : (
          <DataTable label="Takım değişiklikleri, en yenisi önce" minWidth="min-w-[44rem]">
            <thead>
              <tr>
                <th className={th}>Kişi</th>
                <th className={th}>Nereden, nereye</th>
                <th className={th}>Gerekçe</th>
                <th className={th}>Yapan</th>
              </tr>
            </thead>
            <tbody>
              {overview.changes.map((change) => (
                <tr key={change.id}>
                  <th scope="row" className={`${td} font-normal`}>
                    <span className="font-semibold wrap-anywhere">{change.participantName}</span>
                    <span className="block text-[0.9375rem] text-ink-soft">
                      {formatDateTime(change.createdAt)}
                    </span>
                  </th>
                  <td className={td}>
                    {change.fromTeam ?? 'Takımsız'} → {change.toTeam ?? 'Takımdan çıktı'}
                  </td>
                  <td className={`${td} max-w-[22rem] wrap-anywhere`}>{change.reason}</td>
                  <td className={td}>{change.changedByName}</td>
                </tr>
              ))}
            </tbody>
          </DataTable>
        )}
      </section>
    </div>
  );
}
