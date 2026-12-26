import type { ReactNode } from 'react';
import { notFound } from 'next/navigation';
import { SubNav } from '@/components/sub-nav';
import { getPanelEvent } from '@/lib/server-api';

export const metadata = { title: 'Değerlendirme' };

export default async function Layout({
  params,
  children,
}: {
  params: Promise<{ eventId: string }>;
  children: ReactNode;
}) {
  const { eventId } = await params;
  const event = await getPanelEvent(eventId);
  if (!event) notFound();
  const manage = event.isAdmin || event.roles.includes('organizer');
  const jury = event.roles.includes('jury');
  if (!manage && !jury) notFound();
  const base = `/panel/${event.id}/degerlendirme`;
  const items = [
    ...(manage
      ? [
          { href: base, label: 'Atamalar ve sıralama' },
          { href: base + '/kriterler', label: 'Ölçütler' },
          { href: base + '/oduller', label: 'Ödüller' },
        ]
      : []),
    ...(jury ? [{ href: base + '/puanlama', label: 'Puanlama' }] : []),
  ];
  return (
    <>
      <h1 className="text-3xl font-bold">Değerlendirme</h1>
      <SubNav label="Değerlendirme bölümleri" items={items} />
      <div className="mt-6 grid min-w-0 gap-6">{children}</div>
    </>
  );
}
