import { CATEGORY_LABELS } from '@gamejam/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { buttonClass, Notice, textLink } from '@/components/ui';
import { getInvitation, type InvitationDetail } from '@/lib/server-api';
import { InvitationActions } from './invitation-actions';

export const metadata: Metadata = { title: 'Katılım davetin' };

const dateText = new Intl.DateTimeFormat('tr-TR', {
  dateStyle: 'long',
  timeStyle: 'short',
  timeZone: 'Europe/Istanbul',
});

/** "2 gün 3 saat", "5 saat 10 dakika", "40 dakika": kalan süre en büyük iki birimle. */
function remaining(from: string, to: string) {
  const minutes = Math.max(0, Math.floor((Date.parse(to) - Date.parse(from)) / 60_000));
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const mins = minutes % 60;
  if (days > 0) return hours > 0 ? `${days} gün ${hours} saat` : `${days} gün`;
  if (hours > 0) return mins > 0 ? `${hours} saat ${mins} dakika` : `${hours} saat`;
  return `${Math.max(mins, 1)} dakika`;
}

export default async function InvitationPage({ params }: { params: Promise<{ invitationId: string }> }) {
  const { invitationId } = await params;
  const result = await getInvitation(invitationId);
  const signInHref = `/giris?sonra=${encodeURIComponent(`/davet/${invitationId}`)}`;

  if (result.kind === 'signin') {
    return (
      <Shell title="Katılım davetin">
        <p>Davetini görmek ve yanıtlamak için hesabınla giriş yap.</p>
        <p className="text-ink-soft">
          Hesabını henüz etkinleştirmediysen önce davet e-postasındaki bağlantıyla parolanı belirle.
        </p>
        <p>
          <Link href={signInHref} className={`${buttonClass('primary')} min-h-12 w-full`}>
            Giriş yap
          </Link>
        </p>
      </Shell>
    );
  }
  if (result.kind === 'missing') {
    return (
      <Shell title="Davet bulunamadı">
        <p>
          Bu bağlantıda bir davet yok ya da davet başka bir hesaba ait. Davet e-postası hangi adrese geldiyse
          o hesapla giriş yaptığından emin ol.
        </p>
        <p>
          <Link href="/panel" className={textLink}>
            Panelime git
          </Link>
        </p>
      </Shell>
    );
  }

  const invitation = result.invitation;
  const category = invitation.category ? CATEGORY_LABELS[invitation.category] : undefined;
  return (
    <Shell title="Katılım davetin" event={invitation.eventName}>
      {category && invitation.status === 'pending' && (
        <p className="text-lg">
          {invitation.fullName ? `${invitation.fullName}, ` : ''}
          <strong>{category}</strong> kategorisinde seçildin. Tebrikler!
        </p>
      )}
      <StatusBody invitation={invitation} signInHref={signInHref} />
    </Shell>
  );
}

function StatusBody({ invitation, signInHref }: { invitation: InvitationDetail; signInHref: string }) {
  const panel = (
    <p>
      <Link href="/panel" className={textLink}>
        Panelime git
      </Link>
    </p>
  );
  switch (invitation.status) {
    case 'accepted':
      if (invitation.participantStatus && invitation.participantStatus !== 'active') {
        return (
          <>
            <Notice tone="danger">
              {invitation.participantStatus === 'left'
                ? 'Daveti kabul etmiştin, sonra etkinlikten ayrıldın.'
                : 'Daveti kabul etmiştin, sonra katılımın organizatör tarafından sonlandırıldı.'}
            </Notice>
            {panel}
          </>
        );
      }
      return (
        <>
          <Notice tone="success">Katılımın onaylandı. Eğitim programı ve duyurular panelinde.</Notice>
          <p>
            <Link
              href={`/panel/${invitation.eventId}`}
              className={`${buttonClass('primary')} min-h-12 w-full`}
            >
              Etkinlik paneline git
            </Link>
          </p>
        </>
      );
    case 'declined':
      return (
        <>
          <Notice tone="success">Daveti reddettin; bu etkinlikteki yerin bırakıldı.</Notice>
          {panel}
        </>
      );
    case 'expired':
      return (
        <>
          <Notice tone="danger">
            Davetin yanıt süresi doldu; bu etkinlikteki yerin bırakıldı. Bir yanlışlık olduğunu düşünüyorsan
            etkinliğin organizatörüne yaz.
          </Notice>
          {panel}
        </>
      );
    case 'revoked':
      return (
        <>
          <Notice tone="danger">Bu davet organizatör tarafından kapatıldı.</Notice>
          {panel}
        </>
      );
    case 'pending':
      break;
  }

  if (invitation.eventStatus !== 'published') {
    return <Notice tone="danger">Bu etkinlik artık yanıt kabul etmiyor.</Notice>;
  }

  return (
    <>
      <Deadline invitation={invitation} />
      {invitation.needsActivation ? (
        <p>
          Katılımını onaylamak için önce hesabını etkinleştir: davet e-postasındaki bağlantıyla parolanı
          belirle, sonra giriş yapıp bu sayfaya dön.
        </p>
      ) : (
        !invitation.signedInFully && (
          <p>
            Katılımını onaylamak için hesabınla{' '}
            <Link href={signInHref} className={textLink}>
              giriş yap
            </Link>
            ; giriş yapınca bu sayfaya dönersin.
          </p>
        )
      )}
      <InvitationActions
        invitationId={invitation.id}
        rulesHref={`/etkinlik/${encodeURIComponent(invitation.eventSlug)}`}
        canAccept={invitation.signedInFully && !invitation.needsActivation}
        attendanceThreshold={invitation.attendanceThreshold}
      />
    </>
  );
}

function Deadline({ invitation }: { invitation: InvitationDetail }) {
  if (!invitation.expiresAt) {
    return (
      <p className="text-ink-soft">
        Yanıt süren davet e-postası sana ulaştığında başlar; son yanıt zamanı burada görünecek.
      </p>
    );
  }
  return (
    <dl className="grid gap-1 border-y border-line py-4">
      <dt className="text-ink-soft">Son yanıt zamanı</dt>
      <dd className="text-xl font-semibold">
        <time dateTime={invitation.expiresAt}>{dateText.format(new Date(invitation.expiresAt))}</time>
      </dd>
      <dd className="text-ink-soft">{remaining(invitation.now, invitation.expiresAt)} kaldı</dd>
    </dl>
  );
}

function Shell({ title, event, children }: { title: string; event?: string; children: ReactNode }) {
  return (
    <>
      <h1 className="text-4xl font-bold tracking-tight text-balance">{title}</h1>
      {event && <p className="mt-2 text-lg text-ink-soft">{event}</p>}
      <div className="mt-8 grid gap-5">{children}</div>
    </>
  );
}
