import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { SubNav } from '@/components/sub-nav';
import { getPanelEvent } from '@/lib/server-api';

export default async function ApplicationsLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ eventId: string }>;
}) {
  const event = await getPanelEvent((await params).eventId);
  if (!event) notFound();
  // Menüde görünmemek yetki değildir: asıl kapı API'dir. Yetkisi olmayan için sayfa hiç yok sayılır.
  if (!event.isAdmin && !event.roles.includes('organizer')) notFound();

  const base = `/panel/${event.id}/basvurular`;
  return (
    <>
      <h1 className="text-3xl font-bold tracking-tight">Başvurular</h1>
      <SubNav
        label="Başvuru bölümleri"
        items={[
          { href: base, label: 'Liste' },
          { href: `${base}/form`, label: 'Form' },
        ]}
      />
      <div className="mt-8">{children}</div>
    </>
  );
}
