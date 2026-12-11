import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getSettingsOverview, getSponsors } from '@/lib/server-api';
import { SponsorManager } from './sponsor-manager';

export const metadata: Metadata = { title: 'Ayarlar · Sponsorlar' };

export default async function SponsorsPage({ params }: { params: Promise<{ eventId: string }> }) {
  const { eventId } = await params;
  const [overview, items] = await Promise.all([getSettingsOverview(eventId), getSponsors(eventId)]);
  if (!overview) notFound();

  return (
    <>
      <h2 className="text-2xl font-bold">Sponsorlar</h2>
      <p className="mt-1 max-w-prose text-ink-soft">
        Etkinlik sayfasında ad, düzey ve bağlantı görünür. Tutar ve notlar yalnızca organizatörlere açıktır.
      </p>
      <div className="mt-6">
        <SponsorManager
          eventId={overview.event.id}
          items={items}
          readOnly={overview.event.status === 'archived'}
        />
      </div>
    </>
  );
}
