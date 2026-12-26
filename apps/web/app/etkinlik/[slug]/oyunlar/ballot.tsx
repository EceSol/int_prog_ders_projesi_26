'use client';
import { ActionForm } from '@/components/action-form';
import { Select } from '@/components/ui';
import { type Ballot, votingLabels } from '@/lib/jury';
import { formatDateTime } from '@/lib/selection';
export function Voting({ ballot, slug }: { ballot: Ballot; slug: string }) {
  const { window, categories, games } = ballot;
  const options = games
    .filter((g) => !g.own)
    .map((g) => ({ value: g.id, label: g.title + ' · ' + g.teamName }));
  if (!categories.length) return null;
  return (
    <section className="grid gap-4" aria-labelledby="vote">
      <h2 id="vote" className="text-2xl font-bold">
        Halk oylaması
      </h2>
      <p>
        {votingLabels[window.state]}
        {window.startsAt &&
          window.endsAt &&
          ` · ${formatDateTime(window.startsAt)} – ${formatDateTime(window.endsAt)}`}
      </p>
      {window.state === 'open' && (
        <p>Her kategoride bir oyun seçebilirsin. Kendi takımına oy veremezsin. Verilen oy değiştirilemez.</p>
      )}
      {categories.map((c) => (
        <article
          key={c.id}
          className="pixel-frame grid min-w-0 gap-3 bg-surface p-5 wrap-anywhere [--frame:var(--line)]"
        >
          <h3 className="text-xl font-bold">{c.name}</h3>
          {c.description && <p>{c.description}</p>}
          {c.myVote ? (
            <p>
              Oy verdiğin oyun · {games.find((g) => g.id === c.myVote)?.title ?? 'Oyun yayından kaldırıldı'}
            </p>
          ) : (
            window.state === 'open' &&
            (options.length ? (
              <ActionForm
                label="Oy ver"
                variant="primary"
                request={(f) => ({
                  path: `/voting/${encodeURIComponent(slug)}/categories/${c.id}/vote`,
                  method: 'POST',
                  body: { gameId: f.get('gameId') },
                  confirm: `${options.find((g) => g.value === f.get('gameId'))?.label} için oy verilsin mi? Bu oy değiştirilemez.`,
                })}
              >
                <Select
                  name="gameId"
                  label={c.name + ' için oyun seç'}
                  options={options}
                  placeholder="Oyun seç"
                  required
                />
              </ActionForm>
            ) : (
              <p>Şu anda oy verebileceğin bir oyun yok.</p>
            ))
          )}
        </article>
      ))}
    </section>
  );
}
