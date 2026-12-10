import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getFaqs, getSettingsOverview } from '@/lib/server-api';
import { FaqManager } from './faq-manager';

export const metadata: Metadata = { title: 'Ayarlar · SSS' };

export default async function FaqPage({ params }: { params: Promise<{ eventId: string }> }) {
  const { eventId } = await params;
  const [overview, items] = await Promise.all([getSettingsOverview(eventId), getFaqs(eventId)]);
  if (!overview) notFound();

  return (
    <>
      <h2 className="text-2xl font-bold">Sık sorulan sorular</h2>
      <p className="mt-1 max-w-prose text-ink-soft">
        Etkinlik sayfasında bu sırayla görünür. Sırayı Yukarı ve Aşağı düğmeleriyle değiştir.
      </p>
      <div className="mt-6">
        <FaqManager
          eventId={overview.event.id}
          items={items}
          readOnly={overview.event.status === 'archived'}
        />
      </div>
    </>
  );
}
