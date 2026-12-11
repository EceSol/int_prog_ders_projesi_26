import { CATEGORY_LABELS, type EmailStatus } from '@gamejam/shared';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { EmptyState, Notice } from '@/components/ui';
import {
  type AdmissionOverview,
  getAdmissionOverview,
  getPanelEvent,
  type InvitationStatus,
  type ParticipantStatus,
} from '@/lib/server-api';
import {
  CancelParticipant,
  ExtendInvitation,
  InviteApplication,
  InviteNext,
  PublishResults,
  ResendInvitation,
} from './admission-actions';
import { ArchivedNote, Badge, DataTable, td, th } from './_parts';

export const metadata: Metadata = { title: 'Kabul ve davet' };

const dateText = new Intl.DateTimeFormat('tr-TR', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Europe/Istanbul',
});
const date = (value: string | null) => (value ? dateText.format(new Date(value)) : null);

const INVITATION: Record<InvitationStatus, { label: string; tone: 'plain' | 'success' | 'danger' }> = {
  pending: { label: 'Yanıt bekliyor', tone: 'plain' },
  accepted: { label: 'Kabul etti', tone: 'success' },
  declined: { label: 'Reddetti', tone: 'danger' },
  expired: { label: 'Süresi doldu', tone: 'danger' },
  revoked: { label: 'Geri alındı', tone: 'plain' },
};

const MAIL: Record<EmailStatus, string> = {
  queued: 'Sırada',
  sending: 'Gönderiliyor',
  accepted: 'Gönderildi',
  failed: 'Gönderilemedi',
  uncertain: 'Gidip gitmediği belli değil',
};

const PARTICIPANT: Record<ParticipantStatus, { label: string; tone: 'plain' | 'success' | 'danger' }> = {
  active: { label: 'Katılıyor', tone: 'success' },
  left: { label: 'Ayrıldı', tone: 'plain' },
  cancelled: { label: 'İptal edildi', tone: 'danger' },
};

const WAITING: Record<AdmissionOverview['waitlist'][number]['status'], string> = {
  waitlisted: 'Yedekte',
  expired: 'Daveti yanıtsız kaldı',
  selected: 'Asil, davet açılamadı',
};

export default async function AdmissionPage({ params }: { params: Promise<{ eventId: string }> }) {
  const { eventId } = await params;
  const [event, overview] = await Promise.all([getPanelEvent(eventId), getAdmissionOverview(eventId)]);
  if (!event || !overview) notFound();

  const archived = event.status === 'archived';
  // Taslak etkinlikte davet açılmaz; arşivde hiçbir şey değişmez.
  const canAct = event.status === 'published';
  const published = overview.publishedAt !== null;
  const { settings } = overview;
  // Son yanıt anı geçtiyse API yeni davet açmaz: düğmeler de gösterilmez.
  const invitingOpen =
    canAct &&
    published &&
    (settings.lastResponse === null || new Date(settings.lastResponse) > new Date(overview.now));
  const unplaced = overview.waitlist.filter((entry) => entry.status === 'selected').length;
  const free = (category: string) => {
    const quota = overview.quotas.find((item) => item.category === category);
    return quota ? quota.capacity - quota.occupied : 0;
  };

  return (
    <div className="grid grid-cols-1 gap-12">
      <header>
        <h1 className="text-3xl font-bold tracking-tight">Kabul ve davet</h1>
        <p className="mt-2 max-w-prose text-ink-soft">
          Seçim sonuçlarını açıkla, davetlerin yanıtını izle, boşalan yerleri yedek listeden doldur.
        </p>
      </header>

      <section aria-labelledby="sonuclar" className="grid grid-cols-1 gap-4">
        <h2 id="sonuclar" className="text-xl font-bold">
          Sonuçlar
        </h2>
        {!overview.finalList && !published ? (
          <EmptyState title="Kesinleşmiş seçim listesi yok">
            Sonuçlar açıklanmadan önce Seçim bölümünde asil ve yedek listesini kesinleştir.
          </EmptyState>
        ) : published ? (
          <>
            <p className="max-w-prose">Sonuçlar {date(overview.publishedAt)} tarihinde açıklandı.</p>
            {/* Sayfa yeniden yüklense de görünür: veriden hesaplanır, açıklama anındaki sonuca bağlı değildir. */}
            {unplaced > 0 && (
              <Notice tone="danger">
                {unplaced} asil kişiye yer kalmadığı ya da son yanıt anı geçtiği için davet açılamadı. Yedek
                listesinde “Asil, davet açılamadı” olarak görünürler.
              </Notice>
            )}
          </>
        ) : (
          <p className="max-w-prose">
            Liste kesinleşti (sürüm {overview.finalList?.version}).{' '}
            {settings.selectionResultsAt
              ? `Sonuçlar ${date(settings.selectionResultsAt)} tarihinde kendiliğinden açıklanacak.`
              : 'Takvimde açıklanma zamanı yok; sonuçları buradan açıkla.'}
          </p>
        )}
        {/* Hep aynı yerde durur: açıklamadan sonra sayfa yenilenince sonuç özeti kaybolmaz, yalnızca düğme gider. */}
        {canAct && overview.finalList && (
          <PublishResults
            eventId={eventId}
            published={published}
            scheduledAt={date(settings.selectionResultsAt)}
          />
        )}
        <dl className="grid max-w-3xl gap-x-6 gap-y-3 text-[0.9375rem] sm:grid-cols-[14rem_1fr] sm:gap-y-2">
          <div className="grid gap-0.5 sm:contents">
            <dt className="text-ink-soft">Yanıt süresi</dt>
            <dd>
              Davet e-postası gidince {Math.max(settings.invitationHours, settings.minResponseHours)} saat.
              Son yanıt anı yaklaştıysa kısalır ama {settings.minResponseHours} saatten az olmaz; her davetin
              kendi süresi aşağıdaki listede.
            </dd>
          </div>
          <div className="grid gap-0.5 sm:contents">
            <dt className="text-ink-soft">Boşalan yer</dt>
            <dd>
              {settings.autoInviteWaitlist
                ? 'Yedek listeden sıradaki kişi kendiliğinden davet edilir'
                : 'Sıradaki yedeği sen davet edersin'}
            </dd>
          </div>
          <div className="grid gap-0.5 sm:contents">
            <dt className="text-ink-soft">Yedekten davet</dt>
            <dd>
              {settings.waitlistCutoff
                ? `${date(settings.waitlistCutoff)} tarihine kadar${settings.waitlistOpen ? '' : ' (kapandı)'}`
                : settings.waitlistOpen
                  ? 'Açık'
                  : 'Kapalı'}
            </dd>
          </div>
          {settings.lastResponse && (
            <div className="grid gap-0.5 sm:contents">
              <dt className="text-ink-soft">Son yanıt anı</dt>
              <dd>{date(settings.lastResponse)}</dd>
            </div>
          )}
        </dl>
      </section>

      {archived && <ArchivedNote />}

      <section aria-labelledby="kontenjan" className="grid grid-cols-1 gap-4">
        <h2 id="kontenjan" className="text-xl font-bold">
          Kontenjan
        </h2>
        <DataTable label="Kategorilere göre kontenjan">
          <thead>
            <tr>
              <th className={th}>Kategori</th>
              <th className={th}>Kontenjan</th>
              <th className={th}>Onayladı</th>
              <th className={th}>Yanıt bekliyor</th>
              <th className={th}>Boş</th>
              <th className={th}>Yedekte</th>
              <th className={th}>
                <span className="sr-only">İşlem</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {overview.quotas.map((quota) => {
              const open = quota.capacity - quota.occupied;
              return (
                <tr key={quota.category}>
                  <th scope="row" className={`${td} font-semibold`}>
                    {CATEGORY_LABELS[quota.category]}
                  </th>
                  <td className={td}>{quota.capacity}</td>
                  <td className={td}>{quota.confirmed}</td>
                  <td className={td}>{quota.pending}</td>
                  <td className={td}>{Math.max(0, open)}</td>
                  <td className={td}>{quota.waitlisted}</td>
                  <td className={td}>
                    {invitingOpen && settings.waitlistOpen && open > 0 && quota.waitlisted > 0 && (
                      <InviteNext eventId={eventId} category={quota.category} />
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </DataTable>
      </section>

      <section aria-labelledby="davetler" className="grid grid-cols-1 gap-4">
        <h2 id="davetler" className="text-xl font-bold">
          Davetler
        </h2>
        {overview.invitations.length === 0 ? (
          <EmptyState title="Henüz davet yok">
            Sonuçlar açıklanınca asil listedekilere davet kendiliğinden açılır.
          </EmptyState>
        ) : (
          <DataTable label="Davetler, en yenisi önce" minWidth="min-w-[52rem]">
            <thead>
              <tr>
                <th className={th}>Kişi</th>
                <th className={th}>Durum</th>
                <th className={th}>E-posta</th>
                <th className={th}>Son yanıt</th>
                <th className={th}>
                  <span className="sr-only">İşlemler</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {overview.invitations.map((invitation) => {
                const status = INVITATION[invitation.status];
                const pending = invitation.status === 'pending';
                const mailBusy =
                  invitation.mail?.status === 'queued' || invitation.mail?.status === 'sending';
                return (
                  <tr key={invitation.id}>
                    <th scope="row" className={`${td} font-normal`}>
                      <span className="font-semibold">{invitation.fullName}</span>
                      <span className="block text-[0.9375rem] text-ink-soft">
                        {invitation.category ? CATEGORY_LABELS[invitation.category] : '—'}
                        {invitation.attempt > 1 && ` · ${invitation.attempt}. davet`}
                      </span>
                    </th>
                    <td className={td}>
                      <Badge tone={status.tone}>{status.label}</Badge>
                      {invitation.respondedAt && (
                        <span className="block text-[0.9375rem] text-ink-soft">
                          {date(invitation.respondedAt)}
                        </span>
                      )}
                    </td>
                    <td className={td}>
                      {invitation.mail ? MAIL[invitation.mail.status] : 'Henüz oluşturulmadı'}
                      {invitation.mail?.lastError &&
                        (invitation.mail.status === 'failed' || invitation.mail.status === 'uncertain') && (
                          <span className="block max-w-[18rem] text-[0.9375rem] text-danger">
                            {invitation.mail.lastError}
                          </span>
                        )}
                    </td>
                    <td className={td}>
                      {!pending
                        ? '—'
                        : invitation.expiresAt
                          ? date(invitation.expiresAt)
                          : 'E-posta gidince başlar'}
                    </td>
                    <td className={td}>
                      {canAct && pending && (
                        <div className="flex flex-wrap gap-2">
                          {!mailBusy && (
                            <ResendInvitation
                              eventId={eventId}
                              invitationId={invitation.id}
                              name={invitation.fullName}
                            />
                          )}
                          {invitation.expiresAt && (
                            <ExtendInvitation
                              eventId={eventId}
                              invitationId={invitation.id}
                              name={invitation.fullName}
                            />
                          )}
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </DataTable>
        )}
      </section>

      <section aria-labelledby="yedekler" className="grid grid-cols-1 gap-4">
        <h2 id="yedekler" className="text-xl font-bold">
          Yedek listesi
        </h2>
        {overview.waitlist.length === 0 ? (
          <EmptyState title="Davet bekleyen kimse yok">
            Yedek listede sırası gelmemiş ya da daveti yanıtsız kalmış kişiler burada görünür.
          </EmptyState>
        ) : (
          <>
            {canAct && published && !settings.waitlistOpen && (
              <Notice tone="danger">Yedekten davet süresi kapandı; bu listeden yeni davet açılamaz.</Notice>
            )}
            <DataTable label="Yedek listesi, kategori ve sıraya göre">
              <thead>
                <tr>
                  <th className={th}>Sıra</th>
                  <th className={th}>Kişi</th>
                  <th className={th}>Durum</th>
                  <th className={th}>
                    <span className="sr-only">İşlem</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {overview.waitlist.map((entry) => {
                  const invitable =
                    invitingOpen &&
                    free(entry.category) > 0 &&
                    (entry.status === 'selected' || settings.waitlistOpen);
                  return (
                    <tr key={entry.applicationId}>
                      <td className={td}>{entry.rank}</td>
                      <th scope="row" className={`${td} font-normal`}>
                        <span className="font-semibold">{entry.fullName}</span>
                        <span className="block text-[0.9375rem] text-ink-soft">
                          {CATEGORY_LABELS[entry.category]}
                        </span>
                      </th>
                      <td className={td}>{WAITING[entry.status]}</td>
                      <td className={td}>
                        {invitable && (
                          <InviteApplication
                            eventId={eventId}
                            applicationId={entry.applicationId}
                            name={entry.fullName}
                          />
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </DataTable>
          </>
        )}
      </section>

      <section aria-labelledby="katilimcilar" className="grid grid-cols-1 gap-4">
        <h2 id="katilimcilar" className="text-xl font-bold">
          Katılımcılar
        </h2>
        {overview.participants.length === 0 ? (
          <EmptyState title="Henüz katılımcı yok">Daveti kabul eden kişiler burada listelenir.</EmptyState>
        ) : (
          <DataTable label="Katılımcılar, onay sırasına göre">
            <thead>
              <tr>
                <th className={th}>Kişi</th>
                <th className={th}>Durum</th>
                <th className={th}>Onay</th>
                <th className={th}>
                  <span className="sr-only">İşlem</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {overview.participants.map((participant) => {
                const status = PARTICIPANT[participant.status];
                return (
                  <tr key={participant.id}>
                    <th scope="row" className={`${td} font-normal`}>
                      <span className="font-semibold">{participant.fullName}</span>
                      <span className="block text-[0.9375rem] text-ink-soft">
                        {CATEGORY_LABELS[participant.category]}
                      </span>
                    </th>
                    <td className={td}>
                      <Badge tone={status.tone}>{status.label}</Badge>
                      {participant.endedAt && (
                        <span className="block text-[0.9375rem] text-ink-soft">
                          {date(participant.endedAt)}
                        </span>
                      )}
                    </td>
                    <td className={td}>{date(participant.confirmedAt)}</td>
                    <td className={td}>
                      {canAct && participant.status === 'active' && (
                        <CancelParticipant
                          eventId={eventId}
                          participantId={participant.id}
                          name={participant.fullName}
                        />
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </DataTable>
        )}
      </section>
    </div>
  );
}
