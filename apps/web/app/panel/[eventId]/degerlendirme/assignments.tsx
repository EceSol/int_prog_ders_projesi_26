'use client';
import { ActionForm } from '@/components/action-form';
import { Field, Select } from '@/components/ui';
import type { JuryOverview } from '@/lib/jury';

export function AssignmentForm({
  eventId,
  games,
  jurors,
}: {
  eventId: string;
  games: JuryOverview['games'];
  jurors: JuryOverview['jurors'];
}) {
  const path = `/events/${eventId}/jury/assignments`;
  return (
    <div className="grid gap-5">
      <ActionForm
        label="Otomatik ata"
        variant="primary"
        request={() => ({
          path: path + '/auto',
          method: 'POST',
          confirm: 'Her jüri üyesi kendi takımı dışında kalan tüm hazır oyunlara atansın mı?',
          success: 'Uygun oyunlara atamalar tamamlandı.',
        })}
      />
      <details>
        <summary className="cursor-pointer font-semibold">Tek tek ata</summary>
        <ActionForm
          label="Atamayı kaydet"
          request={(form) => ({ path, method: 'POST', body: Object.fromEntries(form) })}
        >
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <Select
              name="gameId"
              label="Oyun"
              required
              placeholder="Oyun seç"
              options={games.map((g) => ({ value: g.gameId, label: g.title + ' · ' + g.teamName }))}
            />
            <Select
              name="jurorId"
              label="Jüri üyesi"
              required
              placeholder="Jüri üyesi seç"
              options={jurors.map((j) => ({ value: j.id, label: `${j.name} · ${j.assigned} atama` }))}
            />
          </div>
        </ActionForm>
      </details>
    </div>
  );
}
export function EvaluationAction({
  eventId,
  evaluation,
}: {
  eventId: string;
  evaluation: JuryOverview['evaluations'][number];
}) {
  const path = `/events/${eventId}/jury/evaluations/${evaluation.id}`;
  if (evaluation.status === 'draft')
    return (
      <ActionForm
        label="Atamayı kaldır"
        request={() => ({
          path,
          method: 'DELETE',
          confirm: 'Bu atama taslak puanlarla birlikte kaldırılsın mı?',
        })}
      />
    );
  return (
    <details>
      <summary className="cursor-pointer font-semibold">Yeniden aç</summary>
      <ActionForm
        label="Düzenlemeye aç"
        request={(form) => ({ path: path + '/reopen', method: 'POST', body: Object.fromEntries(form) })}
      >
        <Field name="reason" label="Yeniden açma gerekçesi" minLength={5} required />
      </ActionForm>
    </details>
  );
}
