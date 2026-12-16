import { EVENT_ROLE_LABELS } from '@gamejam/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { textLink } from '@/components/ui';
import { EVENT_STATUS_LABELS } from '@/lib/labels';
import { getMe, listMyInvitations, type Me } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Etkinliklerim' };

/** Bir kişinin aynı etkinlikte birden çok rolü olabilir; etkinlik tek satırda görünür. */
function groupByEvent(roles: Me['roles']) {
  const events = new Map<
    string,
    { name: string; status: Me['roles'][number]['eventStatus']; roles: string[] }
  >();
  for (const { eventId, eventName, eventStatus, role } of roles) {
    const event = events.get(eventId) ?? { name: eventName, status: eventStatus, roles: [] };
    event.roles.push(EVENT_ROLE_LABELS[role]);
    events.set(eventId, event);
  }
  return [...events];
}

export default async function PanelPage() {
  const me = await getMe();
  if (me?.scope !== 'full') redirect('/giris');
  const events = groupByEvent(me.roles);
  // Davet onaylanana kadar kişinin etkinlikte rolü yoktur; davete giden yol burada görünür.
  const invitations = await listMyInvitations();
  const waiting = (invitations ?? []).filter(
    (invitation) => invitation.status === 'pending' && invitation.eventStatus === 'published',
  );

  return (
    <>
      <h1 className="text-3xl font-bold tracking-tight">Etkinliklerim</h1>
      <p className="mt-3">
        <Link className={textLink} href="/panel/belgelerim">
          Belgelerim →
        </Link>
      </p>
      {me.isAdmin && (
        <p className="mt-2 text-ink-soft">Sistem yöneticisisin; bütün etkinliklere erişebilirsin.</p>
      )}
      {invitations === null && (
        <p role="status" className="mt-6 text-ink-soft">
          Davetlerin şu an yüklenemedi. Bir davet e-postası aldıysan e-postadaki bağlantıyı kullanabilirsin.
        </p>
      )}
      {waiting.length > 0 && (
        <section aria-labelledby="davetler" className="mt-6 rounded-control border border-action px-5 py-4">
          <h2 id="davetler" className="text-lg font-semibold">
            Yanıt bekleyen davetin var
          </h2>
          <ul className="mt-2 grid gap-2">
            {waiting.map((invitation) => (
              <li key={invitation.id}>
                <Link href={`/davet/${invitation.id}`} className={textLink}>
                  {invitation.eventName}: daveti aç
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      {events.length === 0 ? (
        <p className="mt-6 max-w-prose">
          Henüz bir etkinlikte görevin yok. Organizatör seni bir etkinliğe eklediğinde burada görünür.
        </p>
      ) : (
        <ul className="mt-6 divide-y divide-line border-y border-line">
          {events.map(([id, event]) => (
            <li key={id} className="flex flex-wrap items-baseline gap-x-6 gap-y-1 py-4">
              <h2 className="mr-auto text-lg font-semibold">
                <Link href={`/panel/${id}`} className={textLink}>
                  {event.name}
                </Link>
              </h2>
              <span>{event.roles.join(', ')}</span>
              <span className="min-w-20 text-ink-soft">{EVENT_STATUS_LABELS[event.status]}</span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
