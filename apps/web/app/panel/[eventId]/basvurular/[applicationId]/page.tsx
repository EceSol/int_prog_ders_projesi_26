import { CATEGORY_LABELS, CLASS_YEAR_LABELS } from '@gamejam/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { EmptyState, textLink } from '@/components/ui';
import { APPLICATION_STATUS_LABELS, FILE_SCAN_LABELS, formatBytes } from '@/lib/labels';
import { getApplicationDetail, getPanelEvent } from '@/lib/server-api';
import { formatDateTime } from '@/lib/time';
import { ReviewActions } from './review-actions';

export const metadata: Metadata = { title: 'Başvuru' };

function answerText(value: unknown): string {
  if (Array.isArray(value)) return value.join(', ');
  if (typeof value === 'boolean') return value ? 'Evet' : 'Hayır';
  return value === null || value === undefined ? '' : String(value);
}

function Facts({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="grid gap-x-8 gap-y-3 sm:grid-cols-[12rem_minmax(0,1fr)]">
      {rows.map(([term, value]) => (
        <div key={term} className="contents">
          <dt className="font-semibold">{term}</dt>
          <dd className="mb-2 whitespace-pre-line wrap-anywhere sm:mb-0">
            {value || <span className="text-ink-soft">—</span>}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export default async function ApplicationDetailPage({
  params,
}: {
  params: Promise<{ eventId: string; applicationId: string }>;
}) {
  const { eventId, applicationId } = await params;
  const [event, detail] = await Promise.all([
    getPanelEvent(eventId),
    getApplicationDetail(eventId, applicationId),
  ]);
  if (!event || !detail) notFound();
  const { application: app, transcript } = detail;
  const archived = event.status === 'archived';

  return (
    <>
      <p>
        <Link href={`/panel/${eventId}/basvurular`} className={textLink}>
          Başvuru listesi
        </Link>
      </p>
      <div className="mt-3 flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <h2 className="text-2xl font-bold wrap-anywhere">{app.fullName ?? app.email}</h2>
        <span className="rounded-control border border-line px-2 py-0.5 font-semibold">
          {APPLICATION_STATUS_LABELS[app.status]}
        </span>
        <span className="text-ink-soft">Başvuru no {app.number}</span>
      </div>

      {!archived && (
        <section aria-labelledby="islemler" className="mt-6 max-w-3xl">
          <h3 id="islemler" className="sr-only">
            İşlemler
          </h3>
          <ReviewActions
            eventId={eventId}
            applicationId={app.id}
            fileId={transcript?.id ?? null}
            revision={detail.revision}
            can={detail.can}
          />
        </section>
      )}

      <section aria-labelledby="kisi" className="mt-10 max-w-3xl">
        <h3 id="kisi" className="mb-3 text-xl font-bold">
          Aday
        </h3>
        <Facts
          rows={[
            ['Ad soyad', app.fullName],
            ['E-posta', app.email],
            ['Telefon', app.phone],
            ['Kategori', app.category ? CATEGORY_LABELS[app.category] : null],
            ['Öğrenci numarası', app.studentNo],
            ['Fakülte', app.facultyName],
            ['Bölüm', app.departmentName],
            [
              'Sınıf',
              app.classYear === null ? null : (CLASS_YEAR_LABELS[app.classYear] ?? String(app.classYear)),
            ],
            ['Not ortalaması', app.gpa === null ? null : String(app.gpa).replace('.', ',')],
          ]}
        />
      </section>

      <section aria-labelledby="transkript" className="mt-10 max-w-3xl">
        <h3 id="transkript" className="mb-3 text-xl font-bold">
          Transkript
        </h3>
        {transcript ? (
          <div className="grid gap-1 rounded-control border border-line px-4 py-3">
            <p className="font-semibold wrap-anywhere">{transcript.name}</p>
            <p className="text-ink-soft">
              {formatBytes(transcript.sizeBytes)} · {FILE_SCAN_LABELS[transcript.status] ?? transcript.status}{' '}
              · yüklendi {formatDateTime(transcript.receivedAt)}
            </p>
            {transcript.status === 'clean' ? (
              <p>
                <a href={`/api/files/${transcript.id}`} className={textLink}>
                  Transkripti aç
                </a>
              </p>
            ) : (
              <p className="text-ink-soft">
                Dosya güvenlik taramasından geçmeden açılamaz
                {transcript.status === 'rejected'
                  ? '; bu dosya reddedildi, adaydan yenisini isteyebilirsin'
                  : ''}
                .
              </p>
            )}
            {app.studentVerifiedAt && (
              <p className="font-semibold">
                Doğrulandı: {formatDateTime(app.studentVerifiedAt)}
                {app.studentVerifiedByName ? `, ${app.studentVerifiedByName}` : ''}
                {app.verifiedFileId === transcript.id ? '' : ' (başka bir dosya için)'}
              </p>
            )}
          </div>
        ) : (
          <EmptyState title="Transkript yüklenmemiş" />
        )}
      </section>

      <section aria-labelledby="deneyim" className="mt-10 max-w-3xl">
        <h3 id="deneyim" className="mb-3 text-xl font-bold">
          Deneyim ve motivasyon
        </h3>
        <Facts
          rows={[
            ['GitHub', app.githubUsername],
            ['Portfolyo', app.portfolioUrl],
            ['Teknolojiler', app.technologies.join(', ')],
            ['Deneyim', app.experience],
            ['Motivasyon', app.motivation],
          ]}
        />
      </section>

      {detail.answers.length > 0 && (
        <section aria-labelledby="ek" className="mt-10 max-w-3xl">
          <h3 id="ek" className="mb-3 text-xl font-bold">
            Etkinliğe özel sorular
          </h3>
          <Facts rows={detail.answers.map((answer) => [answer.label, answerText(answer.value)])} />
        </section>
      )}

      <section aria-labelledby="gecmis" className="mt-10 max-w-3xl">
        <h3 id="gecmis" className="mb-3 text-xl font-bold">
          Durum geçmişi
        </h3>
        {detail.history.length === 0 ? (
          <p className="text-ink-soft">Henüz bir durum değişikliği yok.</p>
        ) : (
          <ol className="divide-y divide-line border-y border-line">
            {detail.history.map((entry) => (
              <li key={entry.id} className="grid gap-x-6 gap-y-1 py-3 sm:grid-cols-[11rem_minmax(0,1fr)]">
                <span className="text-ink-soft">{formatDateTime(entry.createdAt)}</span>
                <span>
                  <strong>
                    {entry.fromStatus ? `${APPLICATION_STATUS_LABELS[entry.fromStatus]} → ` : ''}
                    {APPLICATION_STATUS_LABELS[entry.toStatus]}
                  </strong>
                  <span className="text-ink-soft"> · {entry.actorName ?? 'Sistem'}</span>
                  {entry.reason && <span className="block wrap-anywhere">{entry.reason}</span>}
                </span>
              </li>
            ))}
          </ol>
        )}
      </section>

      {detail.documentRequests.length > 0 && (
        <section aria-labelledby="talepler" className="mt-10 max-w-3xl">
          <h3 id="talepler" className="mb-3 text-xl font-bold">
            Belge talepleri
          </h3>
          <ul className="divide-y divide-line border-y border-line">
            {detail.documentRequests.map((request) => (
              <li key={request.id} className="py-3">
                <p className="wrap-anywhere">{request.reason}</p>
                <p className="text-ink-soft">
                  {formatDateTime(request.createdAt)} ·{' '}
                  {request.fulfilledAt
                    ? `Karşılandı: ${formatDateTime(request.fulfilledAt)}`
                    : new Date(request.expiresAt) > new Date(detail.now)
                      ? `Son zaman: ${formatDateTime(request.expiresAt)}`
                      : 'Süresi doldu'}
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
