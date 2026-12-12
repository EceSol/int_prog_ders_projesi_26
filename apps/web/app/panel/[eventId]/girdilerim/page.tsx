import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { EmptyState, Notice, textLink } from '@/components/ui';
import { getMyCreativeInputs, getPanelEvent } from '@/lib/server-api';
import { formatDateTime } from '@/lib/time';
import { MyInputsForm } from './my-inputs-form';

export const metadata: Metadata = { title: 'Girdilerim' };

export default async function MyInputsPage({ params }: { params: Promise<{ eventId: string }> }) {
  const { eventId } = await params;
  const [event, mine] = await Promise.all([getPanelEvent(eventId), getMyCreativeInputs(eventId)]);
  if (!event) notFound();

  const archived = event.status === 'archived';
  const deadline = mine?.deadline ? new Date(mine.deadline) : null;

  return (
    <div className="grid grid-cols-1 gap-8">
      <header>
        <h1 className="text-3xl font-bold tracking-tight">Girdilerim</h1>
        <p className="mt-2 max-w-prose text-ink-soft">
          Takımın ekip arkadaşlarının girdileriyle birlikte oyun fikrine temel olur. Girdilerini başka
          takımlar görmez; takımlar kurulunca yalnızca takım arkadaşların görür.
        </p>
      </header>

      {!mine ? (
        <EmptyState title="Girdi girmek için aktif katılımcı olmalısın">
          Bu sayfa etkinliğin katılımcılarına açıktır. Etkinlikten ayrıldıysan ya da katılımın iptal edildiyse
          girdilerine erişemezsin.
        </EmptyState>
      ) : mine.types.length === 0 ? (
        <EmptyState title="Henüz girdi istenmiyor">
          Organizatör girdi türlerini belirleyince burada doldurabileceğin kutular görünür.
        </EmptyState>
      ) : (
        <>
          {!mine.open ? (
            <Notice tone="danger">
              Girdi girme {deadline ? `${formatDateTime(deadline)} tarihinde` : ''} kapandı. Girdilerini
              görebilirsin ama değiştiremezsin.
            </Notice>
          ) : (
            <p className="max-w-prose">
              {deadline
                ? `${formatDateTime(deadline)} tarihine kadar girdilerini girebilir ve değiştirebilirsin.`
                : 'Girdilerini istediğin zaman değiştirebilirsin.'}
            </p>
          )}
          {archived && <Notice tone="danger">Etkinlik arşivde; girdiler yalnızca okunur.</Notice>}
          <MyInputsForm eventId={event.id} types={mine.types} locked={!mine.open || archived} />
          <p>
            <Link href={`/panel/${event.id}/takimim`} className={textLink}>
              Takımım sayfasına git
            </Link>
          </p>
        </>
      )}
    </div>
  );
}
