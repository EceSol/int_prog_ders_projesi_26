import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { FormSection } from '@/components/form-parts';
import { getSettingsOverview } from '@/lib/server-api';
import { EventInfoForm } from './event-info-form';
import { EventLifecycle } from './event-lifecycle';

export const metadata: Metadata = { title: 'Ayarlar · Genel' };

export default async function GeneralSettingsPage({ params }: { params: Promise<{ eventId: string }> }) {
  const overview = await getSettingsOverview((await params).eventId);
  if (!overview) notFound();
  const readOnly = overview.event.status === 'archived';

  return (
    <>
      <h2 className="text-2xl font-bold">Genel</h2>
      <div className="mt-6">
        <FormSection title="Etkinlik bilgileri" description="Etkinlik sayfasında görünen bilgiler.">
          <EventInfoForm event={overview.event} readOnly={readOnly} />
        </FormSection>
        <FormSection title="Yayın durumu">
          <EventLifecycle overview={overview} />
        </FormSection>
      </div>
    </>
  );
}
