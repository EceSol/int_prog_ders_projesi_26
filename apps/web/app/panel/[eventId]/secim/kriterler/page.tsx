import { CriteriaPanel } from './criteria-panel';
export const metadata = { title: 'Seçim · Kriterler' };
export default async function CriteriaPage({ params }: { params: Promise<{ eventId: string }> }) {
  return <CriteriaPanel eventId={(await params).eventId} />;
}
