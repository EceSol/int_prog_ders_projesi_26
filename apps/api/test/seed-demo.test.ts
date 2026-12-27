import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { insertDemoData } from '../src/db/demo-data.js';
import {
  accounts,
  categoryQuotas,
  departments,
  eventArchives,
  events,
  faculties,
  files,
  gameVersionFiles,
  mediaPhotos,
  mediaPosts,
  users,
} from '../src/db/schema/index.js';
import { FileStorage } from '../src/modules/files/file-storage.js';
import { createTestApp, type TestApp } from './support/app.js';

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());

it('örnek yarışmayı ve arşivi bir kez oluşturur; arşiv oyunları tarayıcıda açılır', async () => {
  const first = await t.createEvent({ slug: 'ornek-game-jam', status: 'published' });
  const organizer = await t.createUser({ email: 'organizator@ornek.test' });
  await t.createUser({ email: 'egitmen@ornek.test' });
  await t.createUser({ email: 'juri@ornek.test' });
  await t.grant(organizer.id, first.id, 'organizer');
  await t.db.insert(categoryQuotas).values({ eventId: first.id, category: 'programmer', capacity: 4 });
  const [faculty] = await t.db
    .insert(faculties)
    .values({ name: 'Mühendislik Fakültesi' })
    .returning({ id: faculties.id });
  await t.db.insert(departments).values({ name: 'Bilgisayar Mühendisliği', facultyId: faculty!.id });
  for (const [name, department] of [
    ['Fen-Edebiyat Fakültesi', 'Matematik'],
    ['Güzel Sanatlar Fakültesi', 'Grafik Tasarımı'],
    ['İktisadi ve İdari Bilimler Fakültesi', 'İşletme'],
  ]) {
    const [unit] = await t.db.insert(faculties).values({ name: name! }).returning({ id: faculties.id });
    await t.db.insert(departments).values({ name: department!, facultyId: unit!.id });
  }
  const [account] = await t.db
    .select({ password: accounts.password })
    .from(accounts)
    .where(eq(accounts.userId, organizer.id));

  const now = new Date();
  const storage = t.app.get(FileStorage);
  const run = () => insertDemoData(t.db, storage, account!.password!, now);
  expect(await run()).toContain('ornek-jam-kiyi');
  const changedName = 'Korunan etkinlik adı';
  await t.db.update(events).set({ name: changedName }).where(eq(events.id, first.id));
  const people = await t.db.select({ id: users.id }).from(users);
  const documents = await t.db
    .select({ key: files.storageKey })
    .from(files)
    .where(sql`${files.purpose} <> 'media_photo'`);
  const allFiles = await t.db.select().from(files);
  const photos = await t.db.select().from(mediaPhotos);
  const posts = await t.db.select().from(mediaPosts);
  expect(photos).toHaveLength(4);
  expect(posts).toHaveLength(3);
  expect(documents).toHaveLength(18); // 15 öğrenci belgesi, 3 oyun zip'i
  const builds = await t.db.select().from(gameVersionFiles);
  expect(builds.map(({ path }) => path).sort()).toEqual(
    ['index.html', 'oyun.js', 'stil.css'].flatMap((path) => [path, path, path]),
  );
  documents.push(...builds.map(({ storageKey }) => ({ key: storageKey })));
  for (const { key } of documents) expect(await storage.exists(key)).toBe(true);
  for (const photo of photos) {
    expect(await storage.exists(photo.smallKey)).toBe(true);
    expect(await storage.exists(photo.mediumKey)).toBe(true);
  }

  expect(await run()).toEqual([]);
  expect(await t.db.select({ id: users.id }).from(users)).toEqual(people);
  expect(await t.db.select().from(files)).toEqual(allFiles);
  expect(await t.db.select().from(mediaPhotos)).toEqual(photos);
  expect(await t.db.select().from(mediaPosts)).toEqual(posts);
  const archiveMedia = await t.client().get('/api/public/media/archive?event=ornek-jam-kiyi');
  expect(archiveMedia.body.items).toHaveLength(2);
  expect(archiveMedia.body.items.flatMap((post: { photos: unknown[] }) => post.photos)).toHaveLength(3);
  expect((await t.client().get('/api/public/events/ornek-jam-alacakaranlik/media')).body.items).toEqual([]);
  expect(await t.db.select().from(gameVersionFiles)).toEqual(builds);
  expect((await t.db.select().from(events).where(eq(events.id, first.id)))[0]?.name).toBe(changedName);

  const [jam] = await t.db.select().from(events).where(eq(events.slug, 'ornek-jam-alacakaranlik'));
  const org = await t.signIn(organizer);
  const path = '/api/events/' + jam!.id;
  expect((await org.get(path + '/jam/submissions')).status).toBe(200);
  const member = await t.signIn({ email: 'ornek-jam-alacakaranlik-3@ornek.test' });
  const workspace = path + '/my/team';
  const tasks = (await member.get(workspace + '/tasks')).body.items;
  expect(tasks).toHaveLength(3);
  expect(tasks).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ status: 'todo' }),
      expect.objectContaining({ status: 'doing', assigneeId: expect.any(String) }),
      expect.objectContaining({ status: 'done' }),
    ]),
  );
  expect(
    (await member.get(workspace + '/devlogs')).body.items.map((item: { title: string }) => item.title),
  ).toEqual(['Dört sokak birleştirildi', 'İlk sokak hazır']);
  expect((await member.get(workspace + '/support-tickets')).body).toEqual([
    expect.objectContaining({ status: 'open' }),
    expect.objectContaining({ status: 'resolved', resolution: expect.any(String) }),
  ]);
  expect((await org.get(path + '/jam/submissions')).body.teams).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        name: 'Gece Vardiyası',
        tasks: { done: 1, total: 3 },
        openTickets: 1,
        latestDevlogAt: expect.any(String),
      }),
    ]),
  );
  const game = await member.get(path + '/game');
  expect(game.body.phase).toBe('open');
  expect(game.body.game.versions).toEqual([
    expect.objectContaining({ isFinal: true, kind: 'html5', isPlayableInBrowser: true }),
  ]);
  expect((await org.get(path + '/trainings')).body).toHaveLength(2);
  expect((await org.get(path + '/reports')).body.applications).toMatchObject({
    total: 7,
    accepted: 4,
    rejected: 1,
    reapplicants: 1,
    byStatus: { confirmed: 4, rejected: 1, waitlisted: 1, withdrawn: 1 },
  });
  expect((await org.get(path + '/resources')).body).toMatchObject({
    inventory: expect.arrayContaining([expect.objectContaining({ name: 'Çizim tableti' })]),
    allocations: expect.arrayContaining([expect.objectContaining({ quantity: 1 })]),
    suggestedHeadcount: 4,
  });
  const [coast] = await t.db.select().from(events).where(eq(events.slug, 'ornek-jam-kiyi'));
  const coastReport = (await org.get('/api/events/' + coast!.id + '/reports')).body;
  expect(coastReport).toMatchObject({
    applications: {
      total: 7,
      accepted: 4,
      rejected: 1,
      byStatus: { confirmed: 4, rejected: 1, waitlisted: 1, withdrawn: 1 },
    },
    training: { plannedMinutes: 240, completedMinutes: 240, attendanceRate: 87.5 },
    earnings: { totalKurus: 160_000, paidKurus: 160_000 },
    jury: { expected: 2, completed: 2, results: { awards: 2 } },
  });

  const visitor = t.client();
  const archivePath = '/api/public/events/ornek-jam-kiyi';
  const { body: page } = await visitor.get(archivePath);
  expect(page).toMatchObject({
    year: now.getFullYear() - 1,
    status: 'archived',
    theme: { layout: 'poster' },
    sponsors: [expect.objectContaining({ name: 'Kıyı Atölyeleri' })],
  });
  expect(await t.db.select().from(eventArchives)).toHaveLength(1);
  const gallery = await visitor.get(archivePath + '/games');
  expect(gallery.body.games).toHaveLength(2);
  for (const item of gallery.body.games) {
    expect(item.playable).toBe(true);
    const detail = await visitor.get(archivePath + '/games/' + item.slug);
    expect(detail.body.version.playUrl).toEqual(expect.any(String));
    const files = '/api/oyunlar/' + detail.body.version.id;
    const page = await visitor.get(files + '/index.html');
    expect(page.status).toBe(200);
    expect(page.bytes.toString()).toContain('<h1>' + item.title + '</h1>');
    expect((await visitor.get(files + '/oyun.js')).status).toBe(200);
  }
  const results = await visitor.get(archivePath + '/awards');
  expect(results.status).toBe(200);
  expect(JSON.stringify(results.body)).toContain('En iyi oyun');
});
