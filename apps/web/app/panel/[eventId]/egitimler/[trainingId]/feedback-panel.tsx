'use client';

import { feedbackInputSchema } from '@gamejam/shared';
import { useRouter } from 'next/navigation';
import { Button, EmptyState, Notice, Select, TextArea } from '@/components/ui';
import { api } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import type { FeedbackView } from '@/lib/training-types';
import { useApiForm } from '@/lib/use-api-form';

const ratingOptions = [
  { value: '5', label: '5 · Çok iyi' },
  { value: '4', label: '4 · İyi' },
  { value: '3', label: '3 · Orta' },
  { value: '2', label: '2 · Zayıf' },
  { value: '1', label: '1 · Çok zayıf' },
];

/** Eğitim değerlendirmesi. Yorumlar adsızdır; kimin verdiği kimseye gösterilmez. */
export function FeedbackPanel({
  eventId,
  trainingId,
  feedback,
}: {
  eventId: string;
  trainingId: string;
  feedback: FeedbackView;
}) {
  if (feedback.kind === 'team') {
    return feedback.count === 0 ? (
      <EmptyState title="Henüz değerlendirme yok">
        Eğitim bittikten sonra katılan kişiler puan ve yorum bırakabilir. Yorumlar adsız görünür.
      </EmptyState>
    ) : (
      <>
        <p className="text-lg">
          <span className="font-bold">
            {feedback.average?.toLocaleString('tr-TR', { maximumFractionDigits: 2 })}
          </span>{' '}
          / 5 ortalama · {feedback.count} değerlendirme
        </p>
        <ul className="mt-4 grid gap-3">
          {feedback.items.map((item, index) => (
            <li key={index} className="rounded-control border border-line bg-surface p-4">
              <p className="font-semibold">{item.rating} / 5</p>
              {item.comment && <p className="mt-1 whitespace-pre-line wrap-anywhere">{item.comment}</p>}
              <p className="mt-1 text-[0.9375rem] text-ink-soft">
                <time dateTime={item.createdAt}>{formatDateTime(item.createdAt)}</time>
              </p>
            </li>
          ))}
        </ul>
      </>
    );
  }

  if (feedback.mine) {
    return (
      <div className="rounded-control border border-line bg-surface p-4">
        <p className="font-semibold">Değerlendirmen: {feedback.mine.rating} / 5</p>
        {feedback.mine.comment && (
          <p className="mt-1 whitespace-pre-line wrap-anywhere">{feedback.mine.comment}</p>
        )}
        <p className="mt-2 text-ink-soft">Teşekkürler. Değerlendirme bir kez verilir.</p>
      </div>
    );
  }
  if (!feedback.canSubmit) return <p className="text-ink-soft">{feedback.reason}</p>;
  return <FeedbackForm eventId={eventId} trainingId={trainingId} />;
}

function FeedbackForm({ eventId, trainingId }: { eventId: string; trainingId: string }) {
  const router = useRouter();
  const { onSubmit, pending, error, fields } = useApiForm({
    schema: feedbackInputSchema,
    send: (body) => api(`/events/${eventId}/trainings/${trainingId}/feedback`, { method: 'POST', body }),
    onSuccess: () => {
      router.refresh();
      return true;
    },
  });
  return (
    <form onSubmit={onSubmit} method="post" noValidate className="grid max-w-xl gap-4">
      {error && <Notice tone="danger">{error.message}</Notice>}
      <Select
        name="rating"
        label="Puanın"
        placeholder="Puan seç"
        options={ratingOptions}
        error={fields.rating}
      />
      <TextArea
        name="comment"
        label="Yorumun"
        rows={3}
        maxLength={1000}
        error={fields.comment}
        hint="İsteğe bağlı. Yorumun adsız gösterilir; kimin yazdığı eğitmene de organizatöre de görünmez."
      />
      <div>
        <Button type="submit" pending={pending} pendingLabel="Gönderiliyor">
          Değerlendirmeyi gönder
        </Button>
      </div>
    </form>
  );
}
