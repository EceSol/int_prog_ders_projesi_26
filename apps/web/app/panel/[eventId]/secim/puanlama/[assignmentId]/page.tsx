import { CATEGORY_LABELS } from '@gamejam/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Notice, textLink } from '@/components/ui';
import { APPLICATION_STATUS_LABELS } from '@/lib/labels';
import { formatDateTime, formatScore } from '@/lib/selection';
import { getApplicationEvaluations, getAssignment, isEventArchived } from '@/lib/server-api';
import { ArchivedNote, Badge, DataTable, td, th } from '../../_parts';
import { GithubCardView } from './github-card';
import { PeerEvaluations } from './peer-evaluations';
import { RecuseForm } from './recuse-form';
import { ScoreForm } from './score-form';

export const metadata: Metadata = { title: 'Seçim · Puanla' };

function Item({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-[0.9375rem] text-ink-soft">{label}</dt>
      <dd className="mt-0.5 wrap-anywhere whitespace-pre-line">{children}</dd>
    </div>
  );
}

export default async function AssignmentPage({
  params,
}: {
  params: Promise<{ eventId: string; assignmentId: string }>;
}) {
  const { eventId, assignmentId } = await params;
  const [assignment, archived] = await Promise.all([
    getAssignment(eventId, assignmentId),
    isEventArchived(eventId),
  ]);
  const { application } = assignment;
  const back = `/panel/${eventId.toLowerCase()}/secim/puanlama`;
  // API, başvuru değerlendirmede değilse hem taslağı hem göndermeyi reddeder; ekran da formu göstermez.
  const waiting = assignment.status === 'pending' && assignment.current;
  const inReview = application.status === 'in_review';
  const editable = waiting && inReview && !archived;
  // Puanını gönderen, öteki değerlendiricilerin gönderilmiş puanlarını görür.
  const peers =
    assignment.status === 'submitted' ? await getApplicationEvaluations(eventId, application.id) : undefined;

  return (
    <div className="grid gap-8">
      <Link href={back} className={`${textLink} justify-self-start`}>
        ← Puanlama listesine dön
      </Link>
      <div>
        <h2 className="text-2xl font-bold tracking-tight">
          Başvuru {application.number} · {application.fullName}
        </h2>
        <p className="mt-1 text-ink-soft">
          {CATEGORY_LABELS[application.category]} · {application.classYear}. sınıf ·{' '}
          {APPLICATION_STATUS_LABELS[application.status]}
        </p>
      </div>

      <section aria-labelledby="basvuru" className="rounded-control border border-line bg-surface p-5">
        <h3 id="basvuru" className="text-lg font-bold">
          Başvuru özeti
        </h3>
        <dl className="mt-4 grid gap-4 sm:grid-cols-2">
          <Item label="Fakülte / bölüm">
            {[application.faculty, application.department].filter(Boolean).join(' / ') || '—'}
          </Item>
          <Item label="Not ortalaması">{formatScore(application.gpa)}</Item>
          <Item label="Teknolojiler">{application.technologies?.join(', ') || '—'}</Item>
          <Item label="Portfolyo">
            {application.portfolioUrl ? (
              <a
                href={application.portfolioUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={textLink}
              >
                {application.portfolioUrl}
              </a>
            ) : (
              '—'
            )}
          </Item>
          <div className="sm:col-span-2">
            <Item label="Deneyim">{application.experience || '—'}</Item>
          </div>
          <div className="sm:col-span-2">
            <Item label="Motivasyon">{application.motivation || '—'}</Item>
          </div>
        </dl>
      </section>

      <GithubCardView github={assignment.github} />

      <section aria-labelledby="puanlama">
        <h3 id="puanlama" className="text-lg font-bold">
          Puanlama
        </h3>
        <div className="mt-4 grid gap-5">
          {assignment.status === 'recused' && (
            <Notice tone="danger">
              Bu atamadan çekildin{assignment.recusedReason ? `: ${assignment.recusedReason}` : '.'}
            </Notice>
          )}
          {assignment.status === 'pending' && !assignment.current && (
            <Notice tone="danger">
              Ölçüt sürümü değişti; bu atama artık puanlanamaz. Aynı başvuru yeni sürümle puanlama listende
              yeniden açıldı.
            </Notice>
          )}
          {waiting && !inReview && (
            <p className="max-w-prose rounded-control bg-surface px-4 py-3">
              Bu başvuru artık değerlendirmede değil (durumu: {APPLICATION_STATUS_LABELS[application.status]}
              ). Senden puan beklenmiyor; bu atama için yapman gereken bir şey yok.
            </p>
          )}
          {waiting && inReview && archived && <ArchivedNote />}
          {assignment.status === 'submitted' && (
            <p>Puanın {formatDateTime(assignment.submittedAt)} tarihinde gönderildi ve değiştirilemez.</p>
          )}

          {editable ? (
            <>
              <ScoreForm
                eventId={eventId}
                assignmentId={assignment.id}
                criteria={assignment.criteria}
                initialScores={assignment.scores}
                initialNote={assignment.privateNote}
              />
              <div className="border-t border-line pt-6">
                <h4 className="font-semibold">Adayı tanıyor musun?</h4>
                <p className="mt-1 mb-3 max-w-prose text-ink-soft">
                  Tanıdığın birini puanlamak yerine atamadan çekilebilirsin.
                </p>
                <RecuseForm eventId={eventId} assignmentId={assignment.id} />
              </div>
            </>
          ) : (
            assignment.status !== 'recused' && (
              <>
                <DataTable
                  label={assignment.status === 'submitted' ? 'Verdiğin puanlar' : 'Kayıtlı taslak puanların'}
                  minWidth="min-w-[26rem]"
                >
                  <thead>
                    <tr>
                      <th scope="col" className={th}>
                        Ölçüt
                      </th>
                      <th scope="col" className={th}>
                        Puan
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {assignment.criteria.map((criterion) => (
                      <tr key={criterion.id}>
                        <th scope="row" className={`${td} font-semibold`}>
                          {criterion.name}
                        </th>
                        <td className={td}>
                          {assignment.scores[criterion.id] === undefined ? (
                            <Badge>Girilmedi</Badge>
                          ) : (
                            `${assignment.scores[criterion.id]} / ${criterion.maxScore}`
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </DataTable>
                {assignment.privateNote && (
                  <div>
                    <h4 className="font-semibold">Özel notun</h4>
                    <p className="mt-1 max-w-prose whitespace-pre-line">{assignment.privateNote}</p>
                  </div>
                )}
              </>
            )
          )}
        </div>
      </section>

      {peers !== undefined && <PeerEvaluations data={peers} />}
    </div>
  );
}
