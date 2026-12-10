import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { EventNav } from '@/components/event-nav';
import { visibleNav } from '@/lib/event-nav';
import { getPanelEvent } from '@/lib/server-api';

export default async function EventLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ eventId: string }>;
}) {
  const { eventId } = await params;
  const event = await getPanelEvent(eventId);
  if (!event) notFound();

  return (
    <div className="lg:grid lg:grid-cols-[13rem_minmax(0,1fr)] lg:gap-10">
      <div className="lg:sticky lg:top-6 lg:self-start">
        <p className="text-[0.9375rem] font-semibold text-ink-soft">{event.year}</p>
        <p className="text-lg leading-snug font-bold wrap-anywhere">{event.name}</p>
        <EventNav base={`/panel/${event.id}`} items={visibleNav(event.roles, event.isAdmin)} />
      </div>
      <div className="mt-8 lg:mt-0">
        {event.status === 'archived' && (
          <p className="mb-6 rounded-control bg-surface px-4 py-3 font-semibold">
            Bu etkinlik arşivde; kayıtları görüntüleyebilirsin ama değiştiremezsin.
          </p>
        )}
        {children}
      </div>
    </div>
  );
}
