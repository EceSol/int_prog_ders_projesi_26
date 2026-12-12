import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { TableScroll, td, th } from '@/components/data-table';
import { StatusBadge } from '@/components/status-badge';
import { EmptyState, Notice } from '@/components/ui';
import { formatDate, formatPercent } from '@/lib/format';
import { ATTENDANCE_STATUS_LABELS } from '@/lib/labels';
import { getJson, getPanelEvent } from '@/lib/server-api';
import type { AttendanceSummary, MyAttendance } from '@/lib/training-types';

export const metadata: Metadata = { title: 'Devam' };

const ruleText = (lateCountsAsPercent: number, excusedLeavesDenominator: boolean) =>
  `Geldi 1, geç kaldı %${lateCountsAsPercent}, mazeretsiz ya da kaydı olmayan oturum 0 sayılır. ${
    excusedLeavesDenominator
      ? 'Mazeretli oturumlar oranın hesabına girmez.'
      : 'Mazeretli oturumlar da oranın paydasında kalır.'
  }`;

export default async function AttendancePage({ params }: { params: Promise<{ eventId: string }> }) {
  const event = await getPanelEvent((await params).eventId);
  if (!event) notFound();
  const organizer = event.roles.includes('organizer') || event.isAdmin;
  const participant = event.roles.includes('participant');

  const [summary, mine] = await Promise.all([
    organizer
      ? getJson<AttendanceSummary>(`/events/${event.id}/attendance/summary`)
      : Promise.resolve(undefined),
    participant ? getJson<MyAttendance>(`/events/${event.id}/attendance/me`) : Promise.resolve(undefined),
  ]);

  return (
    <>
      <h1 className="text-3xl font-bold tracking-tight">Devam</h1>
      <p className="mt-2 max-w-prose text-ink-soft">
        Eğitim oturumlarına katılım oranı. Oran yalnızca bitmiş oturumlarla hesaplanır; iptal edilen eğitimler
        sayılmaz.
      </p>

      {mine && (
        <section aria-labelledby="benim" className="mt-8">
          <h2 id="benim" className="mb-3 text-xl font-bold">
            Devam oranın
          </h2>
          {mine.kind !== 'ok' ? (
            <Notice tone="danger">
              {mine.kind === 'missing'
                ? 'Devam bilgini bu hesapla görüntüleyemezsin.'
                : 'Devam oranın şu an yüklenemedi. Sayfayı yenile.'}
            </Notice>
          ) : (
            <Mine data={mine.data} />
          )}
        </section>
      )}

      {summary && (
        <section aria-labelledby="katilimcilar" className="mt-10">
          <h2 id="katilimcilar" className="mb-3 text-xl font-bold">
            Katılımcıların devam oranı
          </h2>
          {summary.kind !== 'ok' ? (
            <Notice tone="danger">Devam özeti şu an yüklenemedi. Sayfayı yenile.</Notice>
          ) : (
            <Summary data={summary.data} />
          )}
        </section>
      )}

      {!summary && !mine && (
        <div className="mt-8">
          <Notice tone="danger">Bu sayfa organizatörler ve katılımcılar içindir.</Notice>
        </div>
      )}
    </>
  );
}

function Mine({ data }: { data: MyAttendance }) {
  return (
    <>
      <p>
        <span className="text-3xl font-bold">{formatPercent(data.rate)}</span>
        <span className="text-ink-soft"> · en az %{data.threshold} gerekir</span>
      </p>
      <div className="mt-4">
        {data.rate === null ? (
          <p className="text-ink-soft">Henüz oranın hesaplanacağı bitmiş oturum yok.</p>
        ) : data.below ? (
          <Notice tone="danger">
            Devam oranın eşiğin altında. Eşiğin altında kalırsan jam’e katılamayabilirsin; kalan oturumlara
            katılmaya dikkat et.
          </Notice>
        ) : (
          <Notice tone="success">Devam oranın eşiğin üstünde. Böyle devam.</Notice>
        )}
      </div>
      <p className="mt-3 max-w-prose text-[0.9375rem] text-ink-soft">
        {ruleText(data.lateCountsAsPercent, data.excusedLeavesDenominator)}
      </p>
      {data.sessions.length === 0 ? (
        <div className="mt-5">
          <EmptyState title="Henüz biten oturum yok">Oturumlar bitince durumun burada görünür.</EmptyState>
        </div>
      ) : (
        <div className="mt-5">
          <TableScroll label="Oturum oturum durumun">
            <table className="w-full min-w-[30rem]">
              <thead className="border-b border-line">
                <tr>
                  <th className={th}>Oturum</th>
                  <th className={th}>Tarih</th>
                  <th className={th}>Durum</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {data.sessions.map((session) => (
                  <tr key={session.id}>
                    <td className={td}>
                      <span className="wrap-anywhere">{session.trainingTitle}</span>
                      <br />
                      <span className="text-[0.9375rem] text-ink-soft">{session.title}</span>
                    </td>
                    <td className={`${td} whitespace-nowrap`}>{formatDate(session.startsAt)}</td>
                    <td className={td}>
                      <StatusBadge
                        tone={session.status === null || session.status === 'absent' ? 'bad' : 'good'}
                      >
                        {session.status ? ATTENDANCE_STATUS_LABELS[session.status] : 'Kayıt yok'}
                      </StatusBadge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
        </div>
      )}
    </>
  );
}

function Summary({ data }: { data: AttendanceSummary }) {
  if (data.items.length === 0) {
    return (
      <EmptyState title="Etkinlikte aktif katılımcı yok">
        Katılımcılar daveti kabul edince burada görünür.
      </EmptyState>
    );
  }
  return (
    <>
      <p>
        Eşik: <strong>%{data.threshold}</strong> · biten oturum: <strong>{data.finishedSessions}</strong> ·
        eşiğin altında: <strong>{data.belowCount}</strong> kişi
      </p>
      <p className="mt-2 max-w-prose text-[0.9375rem] text-ink-soft">
        {ruleText(data.lateCountsAsPercent, data.excusedLeavesDenominator)}
      </p>
      {data.finishedSessions === 0 && (
        <div className="mt-4">
          <Notice tone="success">Henüz biten oturum yok; oranlar oturumlar bitince hesaplanır.</Notice>
        </div>
      )}
      <div className="mt-4">
        <TableScroll label="Katılımcıların devam oranı">
          <table className="w-full min-w-[44rem]">
            <thead className="border-b border-line">
              <tr>
                <th className={th}>Kişi</th>
                <th className={`${th} text-right`}>Geldi</th>
                <th className={`${th} text-right`}>Geç</th>
                <th className={`${th} text-right`}>Mazeretli</th>
                <th className={`${th} text-right`}>Mazeretsiz</th>
                <th className={`${th} text-right`}>Kayıt yok</th>
                <th className={`${th} text-right`}>Oran</th>
                <th className={th}>Durum</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {data.items.map((person) => (
                <tr key={person.participantId}>
                  <td className={td}>
                    <span className="font-semibold wrap-anywhere">{person.name}</span>
                    <br />
                    <span className="text-[0.9375rem] text-ink-soft wrap-anywhere">{person.email}</span>
                  </td>
                  <td className={`${td} text-right`}>{person.present}</td>
                  <td className={`${td} text-right`}>{person.late}</td>
                  <td className={`${td} text-right`}>{person.excused}</td>
                  <td className={`${td} text-right`}>{person.absent}</td>
                  <td className={`${td} text-right`}>{person.missing}</td>
                  <td className={`${td} text-right font-semibold whitespace-nowrap`}>
                    {formatPercent(person.rate)}
                  </td>
                  <td className={td}>
                    {person.below ? (
                      <StatusBadge tone="bad">Eşiğin altında</StatusBadge>
                    ) : (
                      <StatusBadge>Uygun</StatusBadge>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      </div>
    </>
  );
}
