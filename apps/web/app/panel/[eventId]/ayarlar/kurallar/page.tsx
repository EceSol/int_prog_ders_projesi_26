import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getSettingsOverview } from '@/lib/server-api';
import { RulesForms } from './rules-forms';

export const metadata: Metadata = { title: 'Ayarlar · Kurallar' };

export default async function RulesPage({ params }: { params: Promise<{ eventId: string }> }) {
  const overview = await getSettingsOverview((await params).eventId);
  if (!overview) notFound();

  return (
    <>
      <h2 className="text-2xl font-bold">Kurallar</h2>
      <p className="mt-1 max-w-prose text-ink-soft">
        Etkinliğin işleyiş kuralları. Her bölüm ayrı kaydedilir; kaydettiğin değişiklikler denetim kaydına
        yazılır.
      </p>
      <div className="mt-6">
        <RulesForms
          eventId={overview.event.id}
          settings={overview.settings}
          readOnly={overview.event.status === 'archived'}
        />
      </div>
    </>
  );
}
