'use client';
import { useState } from 'react';
import { AWARD_KIND_LABELS, MAX_AWARD_PLACES } from '@gamejam/shared';
import { ActionForm } from '@/components/action-form';
import { Button, Field, Select, TextArea } from '@/components/ui';
import { formatDateTime, formatScore } from '@/lib/selection';
import { type AwardsOverview, type AwardCategory, votingLabels } from '@/lib/jury';

function CategoryForm({ base, category }: { base: string; category?: AwardCategory }) {
  const path = base + '/award-categories' + (category ? '/' + category.id : '');
  return (
    <details className="grid gap-3">
      <summary className="cursor-pointer font-semibold">
        {category ? 'Kategoriyi düzenle' : 'Kategori ekle'}
      </summary>
      <ActionForm
        label={category ? 'Değişiklikleri kaydet' : 'Kategori oluştur'}
        reset={!category}
        request={(f) => ({
          path,
          method: category ? 'PATCH' : 'POST',
          body: { ...Object.fromEntries(f), position: Number(f.get('position')) },
        })}
      >
        <Field
          name="name"
          label="Kategori adı"
          defaultValue={category?.name}
          minLength={2}
          maxLength={80}
          required
        />
        {!category && (
          <Select
            name="kind"
            label="Değerlendirme türü"
            options={Object.entries(AWARD_KIND_LABELS).map(([value, label]) => ({ value, label }))}
          />
        )}
        <TextArea
          name="description"
          label="Açıklama"
          defaultValue={category?.description}
          maxLength={500}
          rows={2}
        />
        <Field
          name="position"
          type="number"
          label="Görünüm sırası"
          defaultValue={category?.position ?? 0}
          min={0}
          max={1000}
          required
        />
      </ActionForm>
      {category && !category.winners.length && (
        <ActionForm
          label="Kategoriyi sil"
          variant="danger"
          request={() => ({ path, method: 'DELETE', confirm: category.name + ' kategorisi silinsin mi?' })}
        />
      )}
    </details>
  );
}

function Winners({ base, category }: { base: string; category: AwardCategory }) {
  const { candidates, winners } = category;
  const path = `${base}/award-categories/${category.id}/awards`;
  const [count, setCount] = useState(Math.max(winners.length, 1));
  const options = candidates.map((c) => ({ value: c.gameId, label: c.title + ' · ' + c.teamName }));
  return (
    <details>
      <summary className="cursor-pointer font-semibold">Kazananları belirle</summary>
      <ActionForm
        label="Kazananları kaydet"
        variant="primary"
        request={(f) => {
          const reason = String(f.get('reason')).trim();
          return {
            path,
            method: 'PUT',
            body: {
              winners: Array.from({ length: count }, (_, i) => ({
                gameId: f.get('game' + i),
                note: f.get('note' + i),
              })),
              reason: reason || undefined,
            },
          };
        }}
      >
        {Array.from({ length: count }, (_, i) => (
          <div key={i} className="mt-3 grid gap-3 sm:grid-cols-2">
            <Select
              name={'game' + i}
              label={`${i + 1}. sıra`}
              placeholder="Oyun seç"
              required
              options={options}
              defaultValue={winners[i]?.gameId ?? ''}
            />
            <Field
              name={'note' + i}
              label="Herkese açık not"
              maxLength={500}
              defaultValue={winners[i]?.note}
            />
          </div>
        ))}
        <div className="flex flex-wrap gap-3">
          {count < Math.min(MAX_AWARD_PLACES, options.length) && (
            <Button variant="quiet" type="button" onClick={() => setCount(count + 1)}>
              Sıra ekle
            </Button>
          )}
          {count > 1 && (
            <Button variant="quiet" type="button" onClick={() => setCount(count - 1)}>
              Son sırayı kaldır
            </Button>
          )}
        </div>
        <TextArea
          name="reason"
          label="Karar gerekçesi"
          hint="Sıralamadan ayrılıyorsan veya eksik değerlendirme varsa en az 5 karakter yaz. Bu gerekçe yayımlanmaz."
          rows={2}
          maxLength={500}
        />
      </ActionForm>
    </details>
  );
}

export function AwardBoard({
  eventId,
  overview,
  archived,
}: {
  eventId: string;
  overview: AwardsOverview;
  archived: boolean;
}) {
  const { categories, results, voting } = overview;
  const base = `/events/${eventId}`;
  const announce = base + '/awards/announce';
  const editable = !archived && !results.announced;
  return (
    <>
      <section className="grid gap-3">
        <h2 className="text-xl font-bold">Ödül kategorileri</h2>
        <p>
          {votingLabels[voting.state]}
          {voting.startsAt &&
            voting.endsAt &&
            ` · ${formatDateTime(voting.startsAt)} – ${formatDateTime(voting.endsAt)}`}
        </p>
        {editable && <CategoryForm base={base} />}
      </section>
      {categories.map((c) => (
        <article
          key={c.id}
          className="pixel-frame grid min-w-0 gap-4 bg-surface p-5 wrap-anywhere [--frame:var(--line)]"
        >
          <h3 className="text-xl font-bold">
            {c.name} · {AWARD_KIND_LABELS[c.kind]}
          </h3>
          {c.description && <p>{c.description}</p>}
          {editable && <CategoryForm base={base} category={c} />}
          {c.missing > 0 && <p>{c.missing} değerlendirme bekleniyor.</p>}
          <ul className="grid gap-2">
            {c.candidates.map((g) => (
              <li key={g.gameId} className="flex flex-wrap justify-between gap-2 border-b border-line pb-2">
                <span>
                  {g.rank !== null && `${g.rank}. `}
                  {g.title} · {g.teamName}
                  {g.tied && ' (eşit)'}
                </span>
                <strong>
                  {c.kind === 'public'
                    ? `${g.votes} oy`
                    : g.score == null
                      ? 'Puan yok'
                      : formatScore(g.score) + ' puan'}
                </strong>
              </li>
            ))}
          </ul>
          {!c.candidates.length && <p>Henüz aday oyun yok.</p>}
          {c.winners.length > 0 && (
            <div className="grid gap-2">
              <h4 className="font-bold">Kazananlar</h4>
              {c.winners.map((w) => (
                <p key={w.rank}>
                  {w.rank}. {w.title} · {w.teamName}
                  {w.note && ' — ' + w.note}
                </p>
              ))}
              {editable && (
                <ActionForm
                  label="Kazananları temizle"
                  variant="danger"
                  request={() => ({
                    path: `${base}/award-categories/${c.id}/awards`,
                    method: 'PUT',
                    body: { winners: [] },
                    confirm: 'Bu kategorideki tüm dereceler kaldırılsın mı?',
                  })}
                />
              )}
            </div>
          )}
          {editable &&
            c.candidates.length > 0 &&
            (c.kind === 'public' && voting.state !== 'closed' ? (
              <p>Halk oylaması bitince kazananları belirleyebilirsin.</p>
            ) : (
              <Winners key={JSON.stringify(c.winners)} base={base} category={c} />
            ))}
        </article>
      ))}
      <section className="grid gap-4">
        <h2 className="text-xl font-bold">Sonuçların açıklanması</h2>
        {results.announcesAt && (
          <p>
            {formatDateTime(results.announcesAt)} · {results.announced ? 'Açıklandı' : 'Planlandı'}
          </p>
        )}
        {editable && results.announcesAt && (
          <ActionForm
            label="Planı iptal et"
            request={() => ({ path: announce, method: 'POST', body: { mode: 'cancel' } })}
          />
        )}
        {editable &&
          (categories.some((c) => c.winners.length) ? (
            <>
              <ActionForm
                label="Açıklamayı planla"
                request={(f) => ({
                  path: announce,
                  method: 'POST',
                  body: { mode: 'schedule', at: f.get('at') },
                })}
              >
                <Field name="at" type="datetime-local" label="Açıklama zamanı (İstanbul)" required />
              </ActionForm>
              <ActionForm
                label="Şimdi açıkla"
                variant="primary"
                request={() => ({
                  path: announce,
                  method: 'POST',
                  body: { mode: 'now' },
                  confirm:
                    'Kaydedilen kazananlar herkese açıklanacak ve puanlama kapanacak. Bu işlem geri alınamaz. Devam edilsin mi?',
                })}
              />
            </>
          ) : (
            <p>Önce en az bir kategoride kazanan belirle.</p>
          ))}
      </section>
    </>
  );
}
