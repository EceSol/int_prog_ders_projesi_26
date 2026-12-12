'use client';

import { answerInputSchema, questionInputSchema } from '@gamejam/shared';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button, EmptyState, Notice, TextArea } from '@/components/ui';
import { api } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import type { QuestionItem } from '@/lib/training-types';
import { useApiForm } from '@/lib/use-api-form';

/** Soru–cevap. Katılımcı sorar; eğitimin ekibi ve organizatör cevaplar. Soranın adı öteki katılımcılara görünmez. */
export function QuestionsPanel({
  eventId,
  trainingId,
  questions,
  canAsk,
  canAnswer,
}: {
  eventId: string;
  trainingId: string;
  questions: QuestionItem[];
  canAsk: boolean;
  canAnswer: boolean;
}) {
  const base = `/events/${eventId}/trainings/${trainingId}/questions`;
  return (
    <>
      {questions.length === 0 ? (
        <EmptyState title="Henüz soru sorulmamış">
          {canAsk ? 'Aklına takılanı aşağıdan sorabilirsin.' : 'Katılımcılar soru sorunca burada görünür.'}
        </EmptyState>
      ) : (
        <ul className="grid gap-3">
          {questions.map((question) => (
            <li key={question.id} className="rounded-control border border-line bg-surface p-4">
              <p className="text-[0.9375rem] text-ink-soft">
                {question.mine ? 'Sen' : question.authorName} ·{' '}
                <time dateTime={question.createdAt}>{formatDateTime(question.createdAt)}</time>
              </p>
              <p className="mt-1 whitespace-pre-line wrap-anywhere">{question.body}</p>
              {question.answer ? (
                <div className="mt-3 border-l-4 border-action pl-3">
                  <p className="text-[0.9375rem] font-semibold text-ink-soft">
                    Cevap
                    {question.answeredAt && (
                      <>
                        {' '}
                        · <time dateTime={question.answeredAt}>{formatDateTime(question.answeredAt)}</time>
                      </>
                    )}
                  </p>
                  <p className="whitespace-pre-line wrap-anywhere">{question.answer}</p>
                </div>
              ) : canAnswer ? (
                <AnswerForm base={base} questionId={question.id} />
              ) : (
                <p className="mt-3 text-ink-soft">Henüz cevaplanmadı.</p>
              )}
            </li>
          ))}
        </ul>
      )}
      {canAsk && <AskForm base={base} />}
    </>
  );
}

function AskForm({ base }: { base: string }) {
  const router = useRouter();
  const [formKey, setFormKey] = useState(0);
  return (
    <AskFields
      key={formKey}
      base={base}
      onDone={() => {
        setFormKey((value) => value + 1);
        router.refresh();
      }}
    />
  );
}

function AskFields({ base, onDone }: { base: string; onDone: () => void }) {
  const { onSubmit, pending, error, fields } = useApiForm({
    schema: questionInputSchema,
    send: (body) => api(base, { method: 'POST', body }),
    onSuccess: () => onDone(),
  });
  return (
    <form onSubmit={onSubmit} method="post" noValidate className="mt-5 grid max-w-xl gap-4">
      {error && <Notice tone="danger">{error.message}</Notice>}
      <TextArea
        name="body"
        label="Eğitmene sorun"
        rows={3}
        maxLength={1000}
        error={fields.body}
        hint="Adın yalnızca eğitmenlere ve organizatöre görünür."
      />
      <div>
        <Button type="submit" variant="quiet" pending={pending} pendingLabel="Gönderiliyor">
          Soruyu gönder
        </Button>
      </div>
    </form>
  );
}

function AnswerForm({ base, questionId }: { base: string; questionId: string }) {
  const router = useRouter();
  const { onSubmit, pending, error, fields } = useApiForm({
    schema: answerInputSchema,
    send: (body) => api(`${base}/${questionId}/answer`, { method: 'POST', body }),
    onSuccess: () => {
      router.refresh();
      return true;
    },
  });
  return (
    <form onSubmit={onSubmit} method="post" noValidate className="mt-3 grid gap-3">
      {error && <Notice tone="danger">{error.message}</Notice>}
      <TextArea name="answer" label="Cevabın" rows={3} maxLength={2000} error={fields.answer} />
      <div>
        <Button type="submit" variant="quiet" pending={pending} pendingLabel="Gönderiliyor">
          Cevapla
        </Button>
      </div>
    </form>
  );
}
