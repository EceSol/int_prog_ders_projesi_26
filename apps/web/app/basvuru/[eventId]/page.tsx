import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { EmptyState, Notice, textLink } from '@/components/ui';
import { APPLICANT_STATUS_TEXT } from '@/lib/labels';
import { type ApplicationView, getApplicantApplication, getMe } from '@/lib/server-api';
import { formatDateTime } from '@/lib/time';
import { ApplicationForm } from './application-form';
import { ApplicationSummary } from './application-summary';
import { TranscriptUpload } from './transcript-upload';
import { WithdrawButton } from './withdraw-button';

export const metadata: Metadata = { title: 'Başvurum' };

/** Başvurunun nerede olduğunu ve son tarihi söyler. */
function Deadline({ view }: { view: ApplicationView }) {
  const { state, startsAt, endsAt } = view.window;
  if (view.event.status === 'archived')
    return <p>Bu etkinlik arşivde; başvurunu görüntüleyebilirsin ama değiştiremezsin.</p>;
  if (state === 'open' && endsAt) {
    return (
      <p>
        Son başvuru zamanı: <strong>{formatDateTime(endsAt)}</strong>
      </p>
    );
  }
  if (state === 'not_open' && startsAt)
    return <p>Başvurular {formatDateTime(startsAt)} tarihinde açılıyor.</p>;
  if (state === 'closed' && endsAt) return <p>Başvuru süresi {formatDateTime(endsAt)} tarihinde bitti.</p>;
  return <p>Başvuru takvimi henüz girilmedi.</p>;
}

export default async function ApplicationPage({ params }: { params: Promise<{ eventId: string }> }) {
  const { eventId } = await params;
  // Yalnızca yönlendirme: veriyi koruyan bu satır değil, API'deki oturum kontrolüdür.
  if (!(await getMe())) redirect(`/basvuru?etkinlik=${encodeURIComponent(eventId)}`);
  const view = await getApplicantApplication(eventId);
  if (!view) notFound();

  const info = view.status ? APPLICANT_STATUS_TEXT[view.status] : null;
  const editing = view.can.edit;

  return (
    <>
      <p>
        <Link href="/basvuru" className={textLink}>
          Başvurularım
        </Link>
      </p>
      <h1 className="mt-3 text-3xl font-bold tracking-tight wrap-anywhere">
        {view.event.name} <span className="text-ink-soft">({view.event.year})</span>
      </h1>

      <section aria-labelledby="durum" className="mt-6 grid max-w-3xl gap-3 border-y border-line py-5">
        <h2 id="durum" className="text-xl font-bold">
          Başvuru durumun
        </h2>
        <p className="text-lg font-semibold">{info ? info.label : 'Henüz başvurmadın'}</p>
        {info && <p className="max-w-prose">{info.text}</p>}
        {!info && editing && <p className="max-w-prose">Formu doldur, transkriptini yükle ve gönder.</p>}
        <Deadline view={view} />
        {view.application?.updatedAt && (
          <p className="text-ink-soft">Son kayıt: {formatDateTime(view.application.updatedAt)}</p>
        )}
      </section>

      {view.documentRequest && (
        <div className="mt-6 max-w-3xl">
          <Notice tone="danger">
            Organizatör transkriptini yeniden yüklemeni istiyor: {view.documentRequest.reason}{' '}
            <strong>Son zaman: {formatDateTime(view.documentRequest.expiresAt)}</strong>
          </Notice>
        </div>
      )}

      <div className="mt-10 max-w-3xl">
        {view.eligibility.blocked ? (
          <EmptyState title="Bu e-posta adresiyle başvuramazsın">
            Bu etkinlik yalnızca {view.eligibility.domains.map((domain) => `@${domain}`).join(', ')} uzantılı
            e-posta adresleriyle başvuru alıyor. Bu adreslerden biriyle yeniden giriş yapabilirsin.
          </EmptyState>
        ) : editing ? (
          <ApplicationForm view={view} />
        ) : view.application ? (
          <div className="grid gap-10">
            <section aria-labelledby="ozet" className="grid gap-4">
              <h2 id="ozet" className="text-2xl font-bold">
                Başvurun
              </h2>
              <ApplicationSummary view={view} />
            </section>
            <section aria-labelledby="transkript" className="grid gap-4">
              <h2 id="transkript" className="text-2xl font-bold">
                Transkript
              </h2>
              <TranscriptUpload
                eventId={view.event.id}
                transcript={view.transcript}
                canUpload={view.can.uploadTranscript}
              />
            </section>
          </div>
        ) : (
          <EmptyState title="Bu etkinlik için başvurun yok">
            {view.window.state === 'closed' ? 'Başvuru süresi bitti.' : 'Başvurular şu an kabul edilmiyor.'}
          </EmptyState>
        )}
      </div>

      {view.can.withdraw && (
        <section aria-labelledby="geri-cek" className="mt-14 max-w-3xl border-t border-line pt-8">
          <h2 id="geri-cek" className="text-xl font-bold">
            Başvurudan vazgeçtin mi?
          </h2>
          <p className="mt-1 mb-4 max-w-prose text-ink-soft">
            Geri çekilen başvuru değerlendirmeye alınmaz ve yeniden açılamaz.
          </p>
          <WithdrawButton eventId={view.event.id} isDraft={view.status === 'draft'} />
        </section>
      )}
    </>
  );
}
