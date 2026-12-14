import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { StatusBadge } from '@/components/status-badge';
import { EmptyState, Notice, textLink } from '@/components/ui';
import { formatDateTime, formatRange, formatTime, hasStarted } from '@/lib/format';
import { ATTENDANCE_STATUS_LABELS, MATERIAL_KIND_LABELS, TRAINING_STATUS_LABELS } from '@/lib/labels';
import { type ApiRead, getJson, getPanelEvent } from '@/lib/server-api';
import type {
  EventStaffRow,
  FeedbackView,
  MaterialItem,
  QuestionItem,
  SessionItem,
  TrainingItem,
} from '@/lib/training-types';
import { FeedbackPanel } from './feedback-panel';
import { AddMaterialForm, UploadMaterialForm } from './material-forms';
import { NewSessionForm } from './new-session-form';
import { QuestionsPanel } from './questions-panel';
import { StaffPanel } from './staff-panel';
import { TrainingActions } from './training-actions';
import { TrainingForm } from '../training-form';

export const metadata: Metadata = { title: 'Eğitim' };

const sectionTitle = 'text-xl font-bold';

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="mt-10">
      <h2 id={id} className={`${sectionTitle} mb-4`}>
        {title}
      </h2>
      {children}
    </section>
  );
}

/** Bir bölümün verisi okunamadıysa bölüm boş görünmez: sebebi açıkça söylenir. */
function Unavailable({ read, what }: { read: ApiRead<unknown>; what: string }) {
  if (read.kind === 'ok') return null;
  return (
    <Notice tone="danger">
      {read.kind === 'missing'
        ? `${what} bu hesapla görüntülenemiyor.`
        : `${what} şu an yüklenemedi. Sayfayı yenile.`}
    </Notice>
  );
}

export default async function TrainingPage({
  params,
}: {
  params: Promise<{ eventId: string; trainingId: string }>;
}) {
  const { eventId, trainingId } = await params;
  const event = await getPanelEvent(eventId);
  if (!event) notFound();
  const organizer = event.roles.includes('organizer') || event.isAdmin;
  const participant = event.roles.includes('participant');
  const base = `/events/${event.id}/trainings/${encodeURIComponent(trainingId)}`;

  const trainingRead = await getJson<TrainingItem>(base);
  if (trainingRead.kind === 'missing') notFound();
  if (trainingRead.kind === 'error') {
    return <Notice tone="danger">Eğitim şu an yüklenemedi. Sayfayı yenileyip yeniden dene.</Notice>;
  }
  const training = trainingRead.data;
  const writable = event.status !== 'archived';

  const [materials, questions, sessions, feedback, candidates] = await Promise.all([
    getJson<MaterialItem[]>(`${base}/materials`),
    getJson<QuestionItem[]>(`${base}/questions`),
    getJson<SessionItem[]>(`/events/${event.id}/trainings/${training.id}/sessions`),
    // Değerlendirme yalnızca katılımcıya ve ekibe/organizatöre anlamlıdır; yönetici hesabı için bölüm gizlenir.
    participant || training.canManage
      ? getJson<FeedbackView>(`${base}/feedback`)
      : Promise.resolve(undefined),
    organizer ? getJson<EventStaffRow[]>(`/events/${event.id}/staff`) : Promise.resolve(undefined),
  ]);

  const planned = training.status === 'planned';

  return (
    <>
      <p>
        <Link href={`/panel/${event.id}/egitimler`} className={textLink}>
          ← Eğitimler
        </Link>
      </p>
      <div className="mt-4 flex flex-wrap items-start gap-x-4 gap-y-2">
        <h1
          className={`text-3xl font-bold tracking-tight wrap-anywhere ${training.status === 'cancelled' ? 'line-through' : ''}`}
        >
          {training.title}
        </h1>
        {!planned && (
          <StatusBadge tone={training.status === 'cancelled' ? 'bad' : 'good'}>
            {TRAINING_STATUS_LABELS[training.status]}
          </StatusBadge>
        )}
      </div>
      <p className="mt-2 text-lg text-ink-soft">
        <time dateTime={training.startsAt}>{formatDateTime(training.startsAt)}</time>
        {' – '}
        <time dateTime={training.endsAt}>{formatTime(training.endsAt)}</time>
        {training.location && <> · {training.location}</>}
      </p>
      {training.description && (
        <p className="mt-4 max-w-prose whitespace-pre-line wrap-anywhere">{training.description}</p>
      )}
      {training.status === 'cancelled' && (
        <div className="mt-4">
          <Notice tone="danger">Bu eğitim iptal edildi.</Notice>
        </div>
      )}

      {organizer && writable && planned && (
        <div className="mt-6 grid gap-4">
          <TrainingActions
            eventId={event.id}
            training={training}
            canComplete={hasStarted(training.startsAt)}
          />
          <details className="rounded-control border border-line bg-surface p-5">
            <summary className="font-semibold">Bilgileri düzenle</summary>
            <div className="mt-5">
              <TrainingForm eventId={event.id} training={training} />
            </div>
          </details>
        </div>
      )}

      <Section id="ekip" title="Ekip">
        {candidates?.kind === 'error' && <Unavailable read={candidates} what="Etkinlik ekibi" />}
        <StaffPanel
          eventId={event.id}
          trainingId={training.id}
          staff={training.staff}
          candidates={candidates?.kind === 'ok' ? candidates.data : []}
          canEdit={organizer && writable && training.status !== 'cancelled'}
        />
      </Section>

      <Section id="oturumlar" title="Oturumlar ve yoklama">
        <Unavailable read={sessions} what="Oturumlar" />
        {sessions.kind === 'ok' && sessions.data.length === 0 && (
          <EmptyState title="Henüz yoklama oturumu yok">
            {training.canManage && writable
              ? 'Yoklama almak için aşağıdan bir oturum ekle.'
              : 'Eğitmen oturum ekleyince yoklama durumun burada görünür.'}
          </EmptyState>
        )}
        {sessions.kind === 'ok' && sessions.data.length > 0 && (
          <ul className="grid gap-3">
            {sessions.data.map((session) => (
              <li key={session.id} className="rounded-control border border-line bg-surface p-4">
                <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
                  <div>
                    <p className="font-semibold">{session.title}</p>
                    <p className="text-ink-soft">
                      <time dateTime={session.startsAt}>{formatRange(session.startsAt, session.endsAt)}</time>
                    </p>
                  </div>
                  {training.canManage ? (
                    <div className="flex flex-wrap items-center gap-3">
                      {session.qrOpen && <StatusBadge tone="good">QR açık</StatusBadge>}
                      <Link
                        href={`/panel/${event.id}/egitimler/${training.id}/oturum/${session.id}`}
                        className={textLink}
                      >
                        Yoklamayı yönet
                      </Link>
                    </div>
                  ) : (
                    <StatusBadge tone={session.myRecord ? 'good' : 'neutral'}>
                      {session.myRecord ? ATTENDANCE_STATUS_LABELS[session.myRecord.status] : 'Kaydın yok'}
                    </StatusBadge>
                  )}
                </div>
                {training.canManage && session.counts && (
                  <p className="mt-2 text-[0.9375rem] text-ink-soft">
                    {ATTENDANCE_STATUS_LABELS.present}: {session.counts.present} ·{' '}
                    {ATTENDANCE_STATUS_LABELS.late}: {session.counts.late} ·{' '}
                    {ATTENDANCE_STATUS_LABELS.excused}: {session.counts.excused} ·{' '}
                    {ATTENDANCE_STATUS_LABELS.absent}: {session.counts.absent}
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
        {training.canManage && writable && training.status !== 'cancelled' && (
          <details className="mt-5 rounded-control border border-line bg-surface p-5">
            <summary className="font-semibold">Oturum ekle</summary>
            <NewSessionForm eventId={event.id} training={training} />
          </details>
        )}
        {participant && (
          <p className="mt-4 text-ink-soft">
            Yoklamayı eğitmenin gösterdiği QR kodu telefonunun kamerasıyla okutarak verirsin. Genel devam
            oranını{' '}
            <Link href={`/panel/${event.id}/devam`} className={textLink}>
              Devam
            </Link>{' '}
            sayfasında görürsün.
          </p>
        )}
      </Section>

      <Section id="materyal" title="Materyal">
        <Unavailable read={materials} what="Materyaller" />
        {materials.kind === 'ok' && materials.data.length === 0 && (
          <EmptyState title="Henüz materyal eklenmemiş">
            {training.canManage && writable
              ? 'Aşağıdan sunum, not ya da bağlantı ekle.'
              : 'Eğitmen materyal ekleyince burada görünür.'}
          </EmptyState>
        )}
        {materials.kind === 'ok' && materials.data.length > 0 && (
          <ul className="grid gap-3">
            {materials.data.map((material) => (
              <li key={material.id} className="rounded-control border border-line bg-surface p-4">
                <p>
                  <span className="font-semibold wrap-anywhere">{material.title}</span>{' '}
                  <StatusBadge>{MATERIAL_KIND_LABELS[material.kind]}</StatusBadge>
                </p>
                {material.body && <p className="mt-2 whitespace-pre-line wrap-anywhere">{material.body}</p>}
                {material.url && (
                  <p className="mt-2 wrap-anywhere">
                    <a href={material.url} target="_blank" rel="noopener noreferrer" className={textLink}>
                      {material.url}
                    </a>{' '}
                    <span className="text-[0.9375rem] text-ink-soft">(yeni sekmede açılır)</span>
                  </p>
                )}
                {material.file &&
                  (material.file.ready ? (
                    <p className="mt-2 wrap-anywhere">
                      <a
                        href={`/api/events/${event.id}/trainings/${training.id}/materials/${material.id}/file`}
                        className={textLink}
                      >
                        {material.file.name}
                      </a>{' '}
                      <span className="text-[0.9375rem] text-ink-soft">
                        (
                        {(material.file.sizeBytes / (1024 * 1024)).toLocaleString('tr-TR', {
                          maximumFractionDigits: 1,
                        })}{' '}
                        MB)
                      </span>
                    </p>
                  ) : (
                    <p className="mt-2 text-ink-soft">
                      {material.file.name}: güvenlik taraması sürüyor, bitince indirilebilir. Birkaç dakika
                      sonra sayfayı yenile.
                    </p>
                  ))}
                <p className="mt-2 text-[0.9375rem] text-ink-soft">
                  {material.uploaderName} ·{' '}
                  <time dateTime={material.createdAt}>{formatDateTime(material.createdAt)}</time>
                </p>
              </li>
            ))}
          </ul>
        )}
        {training.canManage && writable && (
          <div className="mt-5 grid gap-4">
            <details className="rounded-control border border-line bg-surface p-5">
              <summary className="font-semibold">Yazı ya da bağlantı ekle</summary>
              <div className="mt-5">
                <AddMaterialForm eventId={event.id} trainingId={training.id} />
              </div>
            </details>
            <details className="rounded-control border border-line bg-surface p-5">
              <summary className="font-semibold">Dosya yükle</summary>
              <div className="mt-5">
                <UploadMaterialForm eventId={event.id} trainingId={training.id} />
              </div>
            </details>
          </div>
        )}
      </Section>

      <Section id="sorular" title="Soru–cevap">
        <Unavailable read={questions} what="Sorular" />
        {questions.kind === 'ok' && (
          <QuestionsPanel
            eventId={event.id}
            trainingId={training.id}
            questions={questions.data}
            canAsk={participant && writable && training.status !== 'cancelled'}
            canAnswer={training.canManage && writable}
          />
        )}
      </Section>

      {feedback && (
        <Section id="degerlendirme" title="Değerlendirme">
          <Unavailable read={feedback} what="Değerlendirme" />
          {feedback.kind === 'ok' && (
            <FeedbackPanel eventId={event.id} trainingId={training.id} feedback={feedback.data} />
          )}
        </Section>
      )}
    </>
  );
}
