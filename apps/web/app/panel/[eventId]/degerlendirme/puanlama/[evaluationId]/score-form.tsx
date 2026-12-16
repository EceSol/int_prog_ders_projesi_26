'use client';
import { JURY_FEEDBACK_MAX } from '@gamejam/shared';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { api, type ApiFailure } from '@/lib/api';
import type { EvaluationDetail } from '@/lib/jury';
import { Button, Field, Notice, TextArea } from '@/components/ui';

export function ScoreForm({ eventId, item }: { eventId: string; item: EvaluationDetail }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<ApiFailure>();
  const [saved, setSaved] = useState(false);
  return (
    <form
      onChange={() => {
        setSaved(false);
        setError(undefined);
      }}
      onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        const submit = (event.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'submit';
        if (
          pending ||
          (submit &&
            !window.confirm('Değerlendirme gönderildikten sonra kilitlenecek. Puanlarını gönderiyor musun?'))
        )
          return;
        const scores = Object.fromEntries(
          item.criteria.filter((c) => form.get(c.id) !== '').map((c) => [c.id, Number(form.get(c.id))]),
        );
        setSaved(false);
        setError(undefined);
        start(async () => {
          const result = await api(
            `/events/${eventId}/jury/mine/${item.id}/${submit ? 'submit' : 'scores'}`,
            { method: submit ? 'POST' : 'PUT', body: { scores, feedback: form.get('feedback') } },
          );
          if (!result.ok) {
            setError(result.error);
            return;
          }
          setSaved(!submit);
          router.refresh();
        });
      }}
    >
      <fieldset disabled={pending} className="grid min-w-0 gap-5">
        {item.criteria.map((c) => (
          <Field
            key={c.id}
            name={c.id}
            type="number"
            required
            min={c.minScore}
            max={c.maxScore}
            step={1}
            label={`${c.name} · %${c.weight}`}
            hint={`${c.minScore}–${c.maxScore} puan. ${c.description}`}
            defaultValue={item.scores[c.id]}
            error={error?.fields['scores.' + c.id]}
          />
        ))}
        <TextArea
          name="feedback"
          label="Geri bildirim"
          hint="Metni yalnızca sen görebilirsin. Organizatör geri bildirim eklediğini görür."
          defaultValue={item.feedback}
          maxLength={JURY_FEEDBACK_MAX}
          error={error?.fields.feedback}
        />
        {error && <Notice tone="danger">{error.message}</Notice>}
        {saved && <Notice tone="success">Taslak kaydedildi.</Notice>}
        <div className="flex flex-wrap gap-4">
          <Button type="submit" value="draft" formNoValidate variant="quiet" pending={pending}>
            Taslağı kaydet
          </Button>
          <Button type="submit" value="submit" pending={pending}>
            Puanları gönder
          </Button>
        </div>
      </fieldset>
    </form>
  );
}
