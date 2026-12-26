import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { eventSettings, publicVotes } from '../src/db/schema/index.js';
import { createTestApp, type TestApp } from './support/app.js';
import { assignAll, createGame, HOUR, putJurorOnTeam, scoreAndSubmit, setupJury } from './support/jury.js';

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());

async function ballot() {
  const w = await setupJury(t, {
    games: 0,
    jurors: 1,
    settings: { votingStartsAt: new Date(Date.now() - HOUR), votingEndsAt: new Date(Date.now() + HOUR) },
  });
  const game = await createGame(t, w.event.id, { status: 'published' });
  const manager = w.organizer.client;
  const created = await manager.post(w.base + '/award-categories', {
    name: 'Halkın favorisi',
    kind: 'public',
  });
  expect(created.status).toBe(201);
  const category = created.body.id as string;
  const slug = 'e-' + w.event.id;
  const path = '/api/voting/' + slug;
  return {
    ...w,
    category,
    game,
    manager,
    path,
    vote: `${path}/categories/${category}/vote`,
    award: `${w.base}/award-categories/${category}/awards`,
    results: `/api/public/events/${slug}/awards`,
  };
}

it('aynı hesabın eşzamanlı iki oyundan yalnızca birini sayar ve seçim kişiye özel kalır', async () => {
  const w = await ballot();
  const voter = w.jurors[0]!.client;
  const other = await createGame(t, w.event.id, { status: 'published' });
  const both = await Promise.all([w.game, other].map((g) => voter.post(w.vote, { gameId: g.id })));
  expect(both.map((r) => r.status).sort()).toEqual([201, 409]);
  const votes = await t.db.select().from(publicVotes).where(eq(publicVotes.categoryId, w.category));
  expect(votes).toHaveLength(1);
  expect((await voter.get(w.path)).body.categories[0].myVote).toBe(votes[0]!.gameId);
  expect((await w.manager.get(w.path)).body.categories[0].myVote).toBeNull();
  expect((await w.manager.delete(w.base + '/award-categories/' + w.category)).status).toBe(409);
});

it('oturumsuz oyu, kendi takımını, taslak oyunu ve başka etkinliğin oyununu reddeder', async () => {
  const w = await ballot();
  const own = await putJurorOnTeam(t, w.event.id, w.game.teamId);
  expect((await t.client().post(w.vote, { gameId: w.game.id })).status).toBe(401);
  expect((await own.client.get(w.path)).body.games[0].own).toBe(true);
  expect((await own.client.post(w.vote, { gameId: w.game.id })).status).toBe(409);
  const draft = await createGame(t, w.event.id);
  const other = await createGame(t, (await t.createEvent()).id, { status: 'published' });
  for (const game of [draft, other])
    expect((await w.manager.post(w.vote, { gameId: game.id })).status).toBe(404);
});

it('oylama bitmeden ödül vermez, kapanıştan sonra oy almaz ve planlanan sonuçları erken göstermez', async () => {
  const w = await ballot();
  const winners = [{ gameId: w.game.id, note: 'Birinci' }];
  expect((await w.manager.post(w.vote, { gameId: w.game.id })).status).toBe(201);
  expect((await w.manager.put(w.award, { winners })).status).toBe(409);
  await t.db
    .update(eventSettings)
    .set({ votingEndsAt: new Date(Date.now() - 1000) })
    .where(eq(eventSettings.eventId, w.event.id));
  expect((await w.jurors[0]!.client.post(w.vote, { gameId: w.game.id })).body.error.code).toBe(
    'DEADLINE_PASSED',
  );
  expect((await w.manager.put(w.award, { winners })).status).toBe(204);
  const announce = w.base + '/awards/announce';
  expect(
    (await w.manager.post(announce, { mode: 'schedule', at: new Date(Date.now() + HOUR).toISOString() }))
      .status,
  ).toBe(200);
  expect((await t.client().get(w.results)).body).toMatchObject({ announced: false, categories: [] });
  expect((await w.manager.post(announce, { mode: 'cancel' })).body.announcesAt).toBeNull();
  expect((await w.manager.post(announce, { mode: 'now' })).body.announced).toBe(true);
  const result = await t.client().get(w.results);
  expect(result.body.categories[0].winners[0]).toMatchObject({
    title: w.game.title,
    rank: 1,
    note: 'Birinci',
  });
  expect(result.body.categories[0].winners[0]).not.toHaveProperty('gameId');
  expect((await w.manager.put(w.award, { winners: [] })).status).toBe(409);
  expect(
    (await w.manager.patch(w.base + '/award-categories/' + w.category, { name: 'Değişti' })).status,
  ).toBe(409);
  expect((await w.manager.post(announce, { mode: 'cancel' })).status).toBe(409);
});

it('jüri sıralamasından sapma için gerekçe ister, sonuçlar açıklandığında atama ve oy kabul etmez', async () => {
  const w = await ballot();
  const second = await createGame(t, w.event.id);
  await assignAll(w.organizer, w.base);
  await scoreAndSubmit(w.jurors[0]!, w.base, w.set!, w.game.title, 1, 'Akıcı oynanış');
  await scoreAndSubmit(w.jurors[0]!, w.base, w.set!, second.title, 0.5);
  const overview = await w.manager.get(w.base + '/jury/overview');
  expect(overview.body.games[0]).toMatchObject({ score: 100, rank: 1 });
  expect(overview.body.evaluations).toContainEqual(expect.objectContaining({ hasFeedback: true }));
  expect(JSON.stringify(overview.body)).not.toContain('Akıcı oynanış');
  const created = await w.manager.post(w.base + '/award-categories', {
    name: 'En yaratıcı oyun',
    kind: 'jury',
  });
  const path = `${w.base}/award-categories/${created.body.id}/awards`;
  const winners = [{ gameId: second.id }];
  expect((await w.manager.put(path, { winners })).status).toBe(400);
  expect((await w.manager.put(path, { winners, reason: 'Özgün mekanik' })).status).toBe(204);
  expect((await w.manager.post(w.base + '/awards/announce', { mode: 'now' })).status).toBe(200);
  expect((await w.manager.post(w.base + '/jury/assignments/auto')).status).toBe(409);
  expect((await w.manager.post(w.vote, { gameId: w.game.id })).status).toBe(409);
  expect((await w.manager.get(w.path)).body.window.state).toBe('closed');
});
