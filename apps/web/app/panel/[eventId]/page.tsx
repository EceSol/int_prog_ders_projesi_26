import { EVENT_ROLE_LABELS } from '@gamejam/shared';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getPanelEvent } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Bugün' };

export default async function EventTodayPage({ params }: { params: Promise<{ eventId: string }> }) {
  const event = await getPanelEvent((await params).eventId);
  if (!event) notFound();
  const roles = event.roles.map((role) => EVENT_ROLE_LABELS[role]);

  return (
    <>
      <h1 className="text-3xl font-bold tracking-tight">Bugün</h1>
      <p className="mt-2 text-ink-soft">
        {roles.length > 0
          ? `Bu etkinlikteki görevin: ${roles.join(', ')}.`
          : 'Sistem yöneticisi olarak bu etkinliği görüyorsun.'}
      </p>
    </>
  );
}
