import { notFound } from 'next/navigation';
import { getPanelEvent, getRegistry } from '@/lib/server-api';
import { CertificateBoard } from './certificate-board';
export const metadata = { title: 'Belge yönetimi' };
export default async function Page({ params }: { params: Promise<{ eventId: string }> }) {
  const { eventId } = await params;
  const [event, registry] = await Promise.all([getPanelEvent(eventId), getRegistry(eventId)]);
  if (!event) notFound();
  return <CertificateBoard registry={registry} eventId={event.id} status={event.status} />;
}
