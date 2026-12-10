import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { SubNav } from '@/components/sub-nav';
import { getPanelEvent, getSettingsOverview } from '@/lib/server-api';

export default async function SettingsLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ eventId: string }>;
}) {
  const event = await getPanelEvent((await params).eventId);
  if (!event) notFound();
  // Ayarlar yalnızca organizatöre açık: menüde görünmemek yetki değil, asıl kapı API'dir.
  if (!(await getSettingsOverview(event.id))) notFound();

  const base = `/panel/${event.id}/ayarlar`;
  return (
    <>
      <h1 className="text-3xl font-bold tracking-tight">Ayarlar</h1>
      <SubNav
        label="Ayarlar bölümleri"
        items={[
          { href: base, label: 'Genel' },
          { href: `${base}/takvim`, label: 'Takvim' },
          { href: `${base}/kontenjan`, label: 'Kontenjan' },
          { href: `${base}/kurallar`, label: 'Kurallar' },
          { href: `${base}/tema`, label: 'Tema' },
          { href: `${base}/sss`, label: 'SSS' },
          { href: `${base}/sponsorlar`, label: 'Sponsorlar' },
          { href: `${base}/onizleme`, label: 'Ön izleme' },
        ]}
      />
      <div className="mt-8">{children}</div>
    </>
  );
}
