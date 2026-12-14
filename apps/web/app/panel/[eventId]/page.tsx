import { EVENT_ROLE_LABELS, type EventRole, type EventStage } from '@gamejam/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Run } from '@/components/run';
import { StageTimeline } from '@/components/stage-timeline';
import { buttonClass, EmptyState, textLink } from '@/components/ui';
import { getPanelEvent } from '@/lib/server-api';
import { describeStages } from '@/lib/stages';
import { formatDateTime } from '@/lib/time';
import { Icon } from '@/components/sprites';

export const metadata: Metadata = { title: 'Bugün' };

interface Task {
  label: string;
  segment: string;
}

/**
 * Bugün yapılacak iş: göreve ve sürmekte olan (ya da sıradaki) aşamaya göre en fazla iki bağlantı.
 * Yalnızca yol gösterir; sayfaların kendisi ve API yetkiyi ayrıca denetler.
 */
function todayTasks(roles: readonly EventRole[], isAdmin: boolean, stage: EventStage | undefined): Task[] {
  const tasks: Task[] = [];
  if (isAdmin || roles.includes('organizer')) {
    if (!stage) tasks.push({ label: 'Takvimi gir', segment: 'ayarlar/takvim' });
    else if (stage === 'application') tasks.push({ label: 'Başvuruları incele', segment: 'basvurular' });
    else if (stage === 'training')
      tasks.push(
        { label: 'Eğitimleri yönet', segment: 'egitimler' },
        { label: 'Devamı izle', segment: 'devam' },
      );
    else if (stage === 'jam')
      tasks.push(
        { label: 'Takımları gör', segment: 'takimlar' },
        { label: 'Teslimleri izle', segment: 'jam' },
      );
    else tasks.push({ label: 'Teslim edilen oyunlar', segment: 'jam' });
  }
  if (roles.includes('participant')) {
    if (stage === 'training')
      tasks.push(
        { label: 'Eğitim takvimi', segment: 'egitimler' },
        { label: 'Yoklama durumun', segment: 'devam' },
      );
    else if (stage === 'jam')
      tasks.push({ label: 'Oyununu yükle', segment: 'jam' }, { label: 'Takımın', segment: 'takimim' });
    else if (stage === 'results') tasks.push({ label: 'Teslim ettiğin oyun', segment: 'jam' });
    else
      tasks.push(
        { label: 'Yaratıcı girdilerin', segment: 'girdilerim' },
        { label: 'Takımın', segment: 'takimim' },
      );
  }
  if (roles.includes('instructor') || roles.includes('assistant'))
    tasks.push({ label: 'Eğitimlerin', segment: 'egitimler' }, { label: 'Hakediş', segment: 'hakedis' });
  // Aynı sayfa iki görevden gelirse bir kez gösterilir.
  return tasks
    .filter((task, index) => tasks.findIndex((other) => other.segment === task.segment) === index)
    .slice(0, 3);
}

export default async function EventTodayPage({ params }: { params: Promise<{ eventId: string }> }) {
  const event = await getPanelEvent((await params).eventId);
  if (!event) notFound();
  const roles = event.roles.map((role) => EVENT_ROLE_LABELS[role]);

  const rows = describeStages(event.stages, event.now);
  const current = rows.find((row) => row.progress === 'current');
  const next = rows.find((row) => row.progress === 'upcoming');
  const canEdit = event.isAdmin || event.roles.includes('organizer');
  const tasks = todayTasks(event.roles, event.isAdmin, (current ?? next)?.stage);

  return (
    <>
      <h1 className="text-3xl font-bold tracking-tight">Bugün</h1>
      <p className="mt-2 text-ink-soft">
        {roles.length > 0
          ? `Bu etkinlikteki görevin: ${roles.join(', ')}.`
          : 'Sistem yöneticisi olarak bu etkinliği görüyorsun.'}
      </p>

      {tasks.length > 0 && event.status !== 'archived' && (
        <section
          aria-labelledby="siradaki-is"
          className="pixel-frame mt-8 grid max-w-3xl gap-4 bg-surface p-5 [--frame:var(--action)] sm:p-6"
        >
          <h2 id="siradaki-is" className="font-pixel text-xl">
            {current ? `Şu an ${current.label}: sıradaki işin` : 'Sıradaki işin'}
          </h2>
          <ul className="flex flex-wrap gap-4">
            {tasks.map((task, index) => (
              <li key={task.segment}>
                <Link
                  href={`/panel/${event.id}/${task.segment}`}
                  className={buttonClass(index === 0 ? 'primary' : 'quiet')}
                >
                  {task.label}
                  <Icon name="arrow" className="ml-2" />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="asamalar" className="mt-10 max-w-3xl">
        <h2 id="asamalar" className="text-2xl font-bold">
          Etkinlik aşamaları
        </h2>
        {rows.length === 0 ? (
          <div className="mt-3">
            <EmptyState title="Takvim henüz girilmedi">
              {canEdit ? (
                <>
                  Aşamaların tarihlerini{' '}
                  <Link href={`/panel/${event.id}/ayarlar/takvim`} className={textLink}>
                    Ayarlar, Takvim
                  </Link>{' '}
                  bölümünden girebilirsin.
                </>
              ) : (
                'Organizatör tarihleri girince burada görünür.'
              )}
            </EmptyState>
          </div>
        ) : (
          <>
            <p className="mt-2 max-w-prose">
              {current ? (
                <>
                  Şu an <strong>{current.label}</strong> aşamasındayız; {formatDateTime(current.endsAt)}{' '}
                  tarihinde bitiyor.
                </>
              ) : next ? (
                <>
                  Şu an bir aşama sürmüyor. Sıradaki: <strong>{next.label}</strong>,{' '}
                  {formatDateTime(next.startsAt)} tarihinde başlıyor.
                </>
              ) : (
                'Bütün aşamalar tamamlandı.'
              )}
            </p>
            {/* Koşu şeridi göz için: aynı bilgi aşağıdaki tabloda tam tarih ve saatle yazılı. */}
            <div aria-hidden="true" className="sky mt-5 px-5 pt-2 pb-5 sm:px-6">
              <Run rows={rows} live tone="sky" toy={false} />
            </div>
            <div className="mt-4">
              <StageTimeline stages={event.stages} now={event.now} />
            </div>
          </>
        )}
      </section>
    </>
  );
}
