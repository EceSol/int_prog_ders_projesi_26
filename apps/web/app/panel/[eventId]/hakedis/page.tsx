import { formatKurus } from '@gamejam/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { TableScroll, td, th } from '@/components/data-table';
import { StatusBadge } from '@/components/status-badge';
import { buttonClass, EmptyState, Notice, textLink } from '@/components/ui';
import { formatDate, formatDateTime, formatMinutes } from '@/lib/format';
import { EARNING_STATUS_LABELS, STAFF_ROLE_LABELS } from '@/lib/labels';
import { getJson, getPanelEvent } from '@/lib/server-api';
import type { EarningsView, EventStaffRow, LedgerEntry, RateCard, TrainingItem } from '@/lib/training-types';
import { EarningActions } from './earning-actions';
import { RatesPanel } from './rates-panel';

export const metadata: Metadata = { title: 'Hakediş' };

export default async function EarningsPage({ params }: { params: Promise<{ eventId: string }> }) {
  const event = await getPanelEvent((await params).eventId);
  if (!event) notFound();
  const organizer = event.roles.includes('organizer') || event.isAdmin;
  const writable = event.status !== 'archived';

  const [earnings, rates, trainings, staff] = await Promise.all([
    getJson<EarningsView>(`/events/${event.id}/earnings`),
    organizer ? getJson<RateCard[]>(`/events/${event.id}/rates`) : Promise.resolve(undefined),
    organizer ? getJson<TrainingItem[]>(`/events/${event.id}/trainings`) : Promise.resolve(undefined),
    organizer ? getJson<EventStaffRow[]>(`/events/${event.id}/staff`) : Promise.resolve(undefined),
  ]);

  if (earnings.kind === 'missing') {
    return (
      <>
        <h1 className="text-3xl font-bold tracking-tight">Hakediş</h1>
        <div className="mt-6">
          <Notice tone="danger">Hakediş bilgisini bu hesapla görüntüleyemezsin.</Notice>
        </div>
      </>
    );
  }
  if (earnings.kind === 'error') {
    return (
      <>
        <h1 className="text-3xl font-bold tracking-tight">Hakediş</h1>
        <div className="mt-6">
          <Notice tone="danger">Hakediş şu an yüklenemedi. Sayfayı yenileyip yeniden dene.</Notice>
        </div>
      </>
    );
  }
  const view = earnings.data;
  const all = view.scope === 'all';

  return (
    <>
      <h1 className="text-3xl font-bold tracking-tight">Hakediş</h1>
      <p className="mt-2 max-w-prose text-ink-soft">
        {all
          ? 'Eğitmen ve yardımcıların eğitim saati karşılığı hakedişi. Süreyi gir, onayla, ödenince işaretle. Onaylanan satır değişmez; fark için gerekçeli düzeltme eklenir.'
          : 'Eğitim verdiğin saatlerin hakedişi. Süreyi ve ücreti organizatör onaylar; yalnızca kendi satırlarını görürsün.'}
      </p>

      <section aria-labelledby="ozet" className="mt-8">
        <h2 id="ozet" className="sr-only">
          Toplam
        </h2>
        <div className="flex flex-wrap items-end justify-between gap-4">
          <p>
            <span className="block text-[0.9375rem] font-semibold text-ink-soft">
              {all ? 'Etkinlik maliyeti (onaylı + düzeltmeler)' : 'Toplam hakedişin (onaylı + düzeltmeler)'}
            </span>
            <span className="text-3xl font-bold">{formatKurus(view.totalKurus)}</span>
          </p>
          {all && view.items.length > 0 && (
            <a href={`/api/events/${event.id}/earnings/export.csv`} className={buttonClass('quiet')}>
              CSV olarak indir
            </a>
          )}
        </div>
      </section>

      {all && view.people.length > 0 && (
        <section aria-labelledby="kisiler" className="mt-8">
          <h2 id="kisiler" className="mb-3 text-xl font-bold">
            Kişi toplamları
          </h2>
          <TableScroll label="Kişi toplamları">
            <table className="w-full min-w-[22rem]">
              <thead className="border-b border-line">
                <tr>
                  <th className={th}>Kişi</th>
                  <th className={`${th} text-right`}>Toplam</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {view.people.map((person) => (
                  <tr key={person.userId}>
                    <td className={td}>{person.name}</td>
                    <td className={`${td} text-right font-semibold whitespace-nowrap`}>
                      {formatKurus(person.totalKurus)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
        </section>
      )}

      <section aria-labelledby="satirlar" className="mt-10">
        <h2 id="satirlar" className="mb-3 text-xl font-bold">
          Hakediş satırları
        </h2>
        {view.items.length === 0 ? (
          <EmptyState title="Henüz hakediş satırı yok">
            {all ? (
              <>
                Bir eğitime eğitmen ya da yardımcı atayınca satırı otomatik açılır.{' '}
                <Link href={`/panel/${event.id}/egitimler`} className={textLink}>
                  Eğitimlere git
                </Link>
                .
              </>
            ) : (
              'Bir eğitime atandığında hakediş satırın burada görünür.'
            )}
          </EmptyState>
        ) : (
          <TableScroll label="Hakediş satırları">
            <table className="w-full min-w-[56rem]">
              <thead className="border-b border-line">
                <tr>
                  {all && <th className={th}>Kişi</th>}
                  <th className={th}>Eğitim</th>
                  <th className={th}>Planlanan</th>
                  <th className={th}>Gerçekleşen</th>
                  <th className={th}>Onaylanan</th>
                  <th className={th}>Saatlik ücret</th>
                  <th className={`${th} text-right`}>Tutar</th>
                  <th className={th}>Durum</th>
                  {all && writable && <th className={th}>İşlem</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {view.items.map((entry) => (
                  <Row key={entry.id} entry={entry} eventId={event.id} all={all} writable={writable} />
                ))}
              </tbody>
            </table>
          </TableScroll>
        )}
        {all && !writable && view.items.length > 0 && (
          <p className="mt-3 text-ink-soft">Etkinlik arşivde olduğu için satırlar değiştirilemez.</p>
        )}
      </section>

      {organizer && (
        <section aria-labelledby="tarifeler" className="mt-12">
          <h2 id="tarifeler" className="mb-3 text-xl font-bold">
            Saatlik ücret tarifeleri
          </h2>
          {rates?.kind === 'ok' ? (
            <RatesPanel
              eventId={event.id}
              rates={rates.data}
              trainings={trainings?.kind === 'ok' ? trainings.data : []}
              people={staff?.kind === 'ok' ? staff.data : []}
              canChange={writable}
            />
          ) : (
            <Notice tone="danger">Tarifeler şu an yüklenemedi. Sayfayı yenile.</Notice>
          )}
        </section>
      )}
    </>
  );
}

function Row({
  entry,
  eventId,
  all,
  writable,
}: {
  entry: LedgerEntry;
  eventId: string;
  all: boolean;
  writable: boolean;
}) {
  const adjusted = entry.adjustmentKurus !== 0;
  return (
    <tr>
      {all && (
        <td className={td}>
          <span className="font-semibold">{entry.userName}</span>
          <br />
          <span className="text-[0.9375rem] text-ink-soft">{STAFF_ROLE_LABELS[entry.role]}</span>
        </td>
      )}
      <td className={td}>
        <span className="wrap-anywhere">{entry.trainingTitle}</span>
        <br />
        <span className="text-[0.9375rem] text-ink-soft">{formatDate(entry.trainingStartsAt)}</span>
        {!all && <span className="text-[0.9375rem] text-ink-soft"> · {STAFF_ROLE_LABELS[entry.role]}</span>}
      </td>
      <td className={`${td} whitespace-nowrap`}>{formatMinutes(entry.plannedMinutes)}</td>
      <td className={`${td} whitespace-nowrap`}>{formatMinutes(entry.actualMinutes)}</td>
      <td className={`${td} whitespace-nowrap`}>
        {formatMinutes(entry.effectiveMinutes)}
        {adjusted && entry.approvedMinutes !== null && entry.approvedMinutes !== entry.effectiveMinutes && (
          <>
            <br />
            <span className="text-[0.9375rem] text-ink-soft">
              onay: {formatMinutes(entry.approvedMinutes)}
            </span>
          </>
        )}
      </td>
      <td className={`${td} whitespace-nowrap`}>
        {entry.hourlyRateKurus === null ? '—' : formatKurus(entry.hourlyRateKurus)}
      </td>
      <td className={`${td} text-right whitespace-nowrap`}>
        {entry.status === 'pending' ? (
          '—'
        ) : (
          <>
            <span className="font-semibold">{formatKurus(entry.totalKurus)}</span>
            {adjusted && (
              <>
                <br />
                <span className="text-[0.9375rem] text-ink-soft">
                  onay {formatKurus(entry.amountKurus ?? 0)} · düzeltme {entry.adjustmentKurus > 0 ? '+' : ''}
                  {formatKurus(entry.adjustmentKurus)}
                </span>
              </>
            )}
          </>
        )}
      </td>
      <td className={td}>
        <StatusBadge tone={entry.status === 'pending' ? 'neutral' : 'good'}>
          {EARNING_STATUS_LABELS[entry.status]}
        </StatusBadge>
        {entry.status === 'paid' && entry.paidAt && (
          <p className="mt-1 text-[0.9375rem] text-ink-soft">
            <time dateTime={entry.paidAt}>{formatDate(entry.paidAt)}</time>
            {entry.paymentNote && <> · {entry.paymentNote}</>}
          </p>
        )}
        {entry.approvedAt && entry.status === 'approved' && (
          <p className="mt-1 text-[0.9375rem] text-ink-soft">
            <time dateTime={entry.approvedAt}>{formatDateTime(entry.approvedAt)}</time>
          </p>
        )}
      </td>
      {all && writable && (
        <td className={td}>
          <EarningActions eventId={eventId} entry={entry} />
        </td>
      )}
    </tr>
  );
}
