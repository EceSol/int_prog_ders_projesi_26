import type { Metadata } from 'next';
import Link from 'next/link';
import { EmptyState, buttonClass, textLink } from '@/components/ui';
import { APPLICANT_STATUS_TEXT } from '@/lib/labels';
import { type ApplicantEvent, getApplicantOverview, getMe, listApplicantEvents } from '@/lib/server-api';
import { formatDateTime } from '@/lib/time';
import { RequestLinkForm } from './request-link-form';

export const metadata: Metadata = { title: 'Başvuru' };

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function ApplyPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [me, events, raw] = await Promise.all([getMe(), listApplicantEvents(), searchParams]);
  const overview = me ? await getApplicantOverview() : null;
  const wanted = first(raw.etkinlik);

  if (!me || !overview) {
    // Adres hem etkinliğin kimliğiyle hem kısa adıyla gelebilir (etkinlik sayfasındaki "Başvur" bağlantısı kısa adı taşır).
    const initial = events.find((event) => event.id === wanted || event.slug === wanted);
    // Arşivlenen etkinlikler açık etkinlik listesinde yoktur; başvurusu olan biri oturumu bitince buraya
    // başvuru adresiyle (etkinlik kimliği) döner. API, mevcut başvuru sahibine arşivde de bağlantı gönderir.
    const archived: ApplicantEvent[] =
      !initial && wanted && UUID.test(wanted)
        ? [
            {
              id: wanted.toLowerCase(),
              slug: wanted,
              name: 'Daha önce başvurduğun etkinlik',
              year: 0,
              state: 'closed',
              endsAt: '',
              emailDomains: [],
            },
          ]
        : [];
    const choices = [...archived, ...events];
    return (
      <>
        <h1 className="text-3xl font-bold tracking-tight">Başvuru</h1>
        <p className="mt-2 max-w-prose text-ink-soft">
          Başvurmak ya da başvurunun durumunu görmek için parola gerekmez. Okul e-postanı yaz, sana tek
          kullanımlık bir giriş bağlantısı gönderelim.
        </p>
        {choices.length === 0 ? (
          <div className="mt-8">
            <EmptyState title="Şu an başvuruya açık bir etkinlik yok">
              Başvurular açıldığında burada görünür. Etkinlikleri{' '}
              <Link href="/" className={textLink}>
                ana sayfadan
              </Link>{' '}
              takip edebilirsin.
            </EmptyState>
          </div>
        ) : (
          <RequestLinkForm events={choices} initialEventId={initial?.id ?? archived[0]?.id} />
        )}
      </>
    );
  }

  const applied = new Set(overview.applications.map((application) => application.eventId));
  const openToApply = events.filter((event) => event.state === 'open' && !applied.has(event.id));

  return (
    <>
      <h1 className="text-3xl font-bold tracking-tight">Başvurularım</h1>
      <p className="mt-2 text-ink-soft wrap-anywhere">{overview.email}</p>

      <section aria-labelledby="basvurular" className="mt-10">
        <h2 id="basvurular" className="text-2xl font-bold">
          Başvurduğun etkinlikler
        </h2>
        {overview.applications.length === 0 ? (
          <div className="mt-3">
            <EmptyState title="Henüz bir başvurun yok">
              {openToApply.length > 0
                ? 'Aşağıdan başvuruya açık bir etkinlik seçerek başlayabilirsin.'
                : 'Başvuruya açık etkinlik olduğunda burada görünür.'}
            </EmptyState>
          </div>
        ) : (
          <ul className="mt-3 divide-y divide-line border-y border-line">
            {overview.applications.map((application) => (
              <li
                key={application.eventId}
                className="grid gap-x-6 gap-y-1 py-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-baseline"
              >
                <div className="min-w-0">
                  <h3 className="text-lg font-semibold wrap-anywhere">
                    <Link href={`/basvuru/${application.eventId}`} className={textLink}>
                      {application.eventName} ({application.year})
                    </Link>
                  </h3>
                  <p className="mt-1 text-ink-soft">
                    {application.submittedAt
                      ? `Gönderildi: ${formatDateTime(application.submittedAt)}`
                      : 'Henüz gönderilmedi'}
                  </p>
                </div>
                <p className="font-semibold">{APPLICANT_STATUS_TEXT[application.status].label}</p>
              </li>
            ))}
          </ul>
        )}
      </section>

      {openToApply.length > 0 && (
        <section aria-labelledby="acik" className="mt-12">
          <h2 id="acik" className="text-2xl font-bold">
            Başvuruya açık etkinlikler
          </h2>
          <ul className="mt-3 divide-y divide-line border-y border-line">
            {openToApply.map((event) => (
              <li key={event.id} className="flex flex-wrap items-center gap-x-6 gap-y-3 py-4">
                <div className="mr-auto min-w-0">
                  <h3 className="text-lg font-semibold wrap-anywhere">
                    {event.name} ({event.year})
                  </h3>
                  <p className="text-ink-soft">Son başvuru: {formatDateTime(event.endsAt)}</p>
                </div>
                <Link href={`/basvuru/${event.id}`} className={buttonClass('primary')}>
                  Başvuruya başla
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
