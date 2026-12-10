import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { StageTimeline } from '@/components/stage-timeline';
import { getSettingsOverview } from '@/lib/server-api';
import { StagesForm } from './stages-form';

export const metadata: Metadata = { title: 'Ayarlar · Takvim' };

export default async function SchedulePage({ params }: { params: Promise<{ eventId: string }> }) {
  const overview = await getSettingsOverview((await params).eventId);
  if (!overview) notFound();

  return (
    <div className="grid max-w-2xl gap-8">
      <div>
        <h2 className="text-2xl font-bold">Takvim</h2>
        <p className="mt-1 max-w-prose text-ink-soft">
          Dört aşamanın tarihleri. Saatler İstanbul saatidir. Bir aşama bitmeden sonrakisi başlayamaz.
        </p>
      </div>
      {overview.stages.length > 0 && <StageTimeline stages={overview.stages} now={overview.now} />}
      <StagesForm
        eventId={overview.event.id}
        stages={overview.stages}
        applicationLocked={overview.selectionListFinal}
        readOnly={overview.event.status === 'archived'}
      />
    </div>
  );
}
