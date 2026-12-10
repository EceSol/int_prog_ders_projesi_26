import { EVENT_ROLE_LABELS } from '@gamejam/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { textLink } from '@/components/ui';
import { EVENT_STATUS_LABELS } from '@/lib/labels';
import { getMe, type Me } from '@/lib/server-api';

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
  if (!me) redirect('/giris');
  const events = groupByEvent(me.roles);

  return (
    <>
      <h1 className="text-3xl font-bold tracking-tight">Etkinliklerim</h1>
      {me.isAdmin && (
        <p className="mt-2 text-ink-soft">Sistem yöneticisisin; bütün etkinliklere erişebilirsin.</p>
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
