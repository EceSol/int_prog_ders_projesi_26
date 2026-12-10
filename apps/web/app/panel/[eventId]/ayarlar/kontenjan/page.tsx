import { CATEGORIES } from '@gamejam/shared';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getSettingsOverview } from '@/lib/server-api';
import { QuotaForm } from './quota-form';

export const metadata: Metadata = { title: 'Ayarlar · Kontenjan' };

export default async function QuotaPage({ params }: { params: Promise<{ eventId: string }> }) {
  const overview = await getSettingsOverview((await params).eventId);
  if (!overview) notFound();

  return (
    <div className="max-w-2xl">
      <h2 className="text-2xl font-bold">Kontenjan</h2>
      <p className="mt-1 max-w-prose text-ink-soft">
        Her kategori için kaç kişinin kabul edileceği ve kaç kişinin yedek listede bekleyebileceği. Her
        değişiklik gerekçesiyle denetim kaydına yazılır.
      </p>
      <div className="mt-6">
        {CATEGORIES.map((category) => (
          <QuotaForm
            key={category}
            eventId={overview.event.id}
            category={category}
            quota={overview.quotas.find((quota) => quota.category === category)}
            readOnly={overview.event.status === 'archived'}
          />
        ))}
      </div>
    </div>
  );
}
