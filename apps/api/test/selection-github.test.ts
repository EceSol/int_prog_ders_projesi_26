import { eq, sql } from 'drizzle-orm';
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { githubProfiles } from '../src/db/schema/index.js';
import { createTestApp, type TestApp } from './support/app.js';
import {
  assignmentOf,
  createApplication,
  type SelectionWorld,
  setupSelection,
  submitScores,
} from './support/selection-fixtures.js';

/**
 * Kabul testi 21: GitHub kapalı, yavaş ya da kotası dolmuş olsa da değerlendirme ekranı açılır,
 * son bilinen veri "eski veri" olarak döner, hata kullanıcıya 500 olarak gitmez, eksik veri sıfır puan sayılmaz.
 * GitHub yerine yerel sahte bir HTTP sunucusu konuşur: internete hiç çıkılmaz.
 */

type Mode = 'ok' | 'not_found' | 'quota' | 'down' | 'reset' | 'redirect' | 'bad_json' | 'slow';

class FakeGithub {
  mode: Mode = 'ok';
  requests: { path: string; headers: IncomingHttpHeaders }[] = [];
  url = '';
  private server: Server | undefined;

  async start() {
    this.server = createServer((request, response) => {
      this.requests.push({ path: request.url ?? '', headers: request.headers });
      const send = (status: number, body: unknown, headers: Record<string, string> = {}) => {
        response.writeHead(status, { 'content-type': 'application/json', ...headers });
        response.end(JSON.stringify(body));
      };
      const path = request.url ?? '';
      switch (this.mode) {
        case 'reset':
          request.socket.destroy();
          return;
        case 'down':
          send(500, { message: 'Server Error' });
          return;
        case 'not_found':
          send(404, { message: 'Not Found' });
          return;
        case 'quota':
          send(403, { message: 'API rate limit exceeded' }, { 'x-ratelimit-remaining': '0' });
          return;
        case 'redirect':
          response.writeHead(302, { location: '/elsewhere' });
          response.end();
          return;
        case 'bad_json':
          send(200, { public_repos: 'çok', followers: null });
          return;
        case 'slow':
          // Yanıt hiç gelmez: istemcinin 3 saniyelik zaman aşımı devreye girer.
          return;
        case 'ok':
          if (path.includes('/repos')) {
            send(200, [
              { language: 'TypeScript', pushed_at: '2026-02-01T10:00:00Z', fork: false },
              { language: 'TypeScript', pushed_at: '2026-03-01T10:00:00Z', fork: false },
              { language: 'Go', pushed_at: '2025-01-01T00:00:00Z', fork: false },
              { language: 'Python', pushed_at: '2024-01-01T00:00:00Z', fork: true },
              { language: null, pushed_at: null },
            ]);
          } else {
            send(200, { login: 'ornek', public_repos: 7, followers: 12, created_at: '2019-05-01T00:00:00Z' });
          }
          return;
      }
    });
    await new Promise<void>((resolve) => this.server!.listen(0, '127.0.0.1', resolve));
    this.url = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }

  stop() {
    this.server?.closeAllConnections();
    return new Promise<void>((resolve) => this.server?.close(() => resolve()));
  }

  reset(mode: Mode = 'ok') {
    this.mode = mode;
    this.requests = [];
  }

  get paths() {
    return this.requests.map((request) => request.path);
  }
}

const github = new FakeGithub();
beforeAll(() => github.start());
afterAll(() => github.stop());
beforeEach(() => github.reset());

const base = (world: SelectionWorld) => `/api/events/${world.event.id}`;

/** Tek değerlendirici, tek başvuru; başvurunun GitHub kullanıcı adı verilir. */
async function prepare(t: TestApp, githubUsername: string | null, portfolioUrl: string | null = null) {
  const world = await setupSelection(t, { organizers: 1, required: 1 });
  const application = await createApplication(t, world.event.id, { githubUsername, portfolioUrl });
  const [organizer] = world.organizers as [SelectionWorld['organizers'][number]];
  await organizer.client.post(`${base(world)}/assignments/auto`);
  const assignment = (await assignmentOf(t, application.id, organizer.id))!;
  const view = () => organizer.client.get(`${base(world)}/assignments/${assignment.id}`);
  return { world, application, organizer, assignment, view };
}

const profileRow = (t: TestApp, username: string) =>
  t.db.select().from(githubProfiles).where(eq(githubProfiles.username, username));

describe('GitHub çalışırken', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await createTestApp({ GITHUB_API_URL: github.url });
  });
  afterAll(() => t.close());

  it('özet kartı gelir, kayda yazılır; 24 saat içinde GitHub’a yeniden gidilmez', async () => {
    const { view } = await prepare(t, 'Ornek-Kullanici');
    const first = await view();
    expect(first.status).toBe(200);
    expect(first.body.github).toMatchObject({
      username: 'ornek-kullanici',
      state: 'fresh',
      error: null,
      profileUrl: 'https://github.com/ornek-kullanici',
      summary: {
        publicRepos: 7,
        followers: 12,
        // Çatallanmış (fork) depo dil sayısına girmez.
        languages: { TypeScript: 2, Go: 1 },
        lastPushAt: '2026-03-01T10:00:00.000Z',
        createdAt: '2019-05-01T00:00:00Z',
      },
    });
    // Kullanıcı adı küçük harfe çevrilip kaydedilir; yalnızca sabit adresteki iki yola gidilir.
    expect(github.paths).toEqual([
      '/users/ornek-kullanici',
      '/users/ornek-kullanici/repos?per_page=100&sort=pushed',
    ]);
    expect(github.requests[0]?.headers.authorization).toBeUndefined();
    expect(github.requests[0]?.headers['user-agent']).toBeTruthy();
    expect(await profileRow(t, 'ornek-kullanici')).toHaveLength(1);

    const second = await view();
    expect(second.body.github.state).toBe('fresh');
    expect(github.requests).toHaveLength(2);
  });

  it('24 saatten eski kayıt yeniden sorulur ve güncellenir', async () => {
    const { view } = await prepare(t, 'yenilenen-kullanici');
    await view();
    await t.db
      .update(githubProfiles)
      .set({ fetchedAt: sql`now() - interval '2 days'` })
      .where(eq(githubProfiles.username, 'yenilenen-kullanici'));
    github.reset();
    const response = await view();
    expect(response.body.github.state).toBe('fresh');
    expect(github.requests).toHaveLength(2);
    const [row] = await profileRow(t, 'yenilenen-kullanici');
    expect(Date.now() - row!.fetchedAt!.getTime()).toBeLessThan(60_000);
  });

  it('geçersiz kullanıcı adı için GitHub’a hiç istek atılmaz; ekran açılır', async () => {
    for (const name of [
      'a--b',
      '-abc',
      'abc-',
      'x'.repeat(40),
      'a/b',
      '../etc/passwd',
      'a b',
      'ece@x',
      'a?b=c',
      'ç-ğ',
    ]) {
      const { view } = await prepare(t, name);
      const response = await view();
      expect(response.status, name).toBe(200);
      expect(response.body.github, name).toMatchObject({
        state: 'unavailable',
        summary: null,
        profileUrl: null,
      });
    }
    expect(github.requests).toHaveLength(0);
  });

  it('kullanıcı adı verilmemişse kart "yok" der, istek atılmaz', async () => {
    const { view } = await prepare(t, null);
    expect((await view()).body.github).toMatchObject({ state: 'none', summary: null });
    expect(github.requests).toHaveLength(0);
  });

  it('GitHub verisi puana katılmaz: kart bozuk olsa da liste puanı aynı çıkar', async () => {
    const world = await setupSelection(t, { organizers: 1, required: 1 });
    github.mode = 'down';
    const [withGithub, without] = [
      await createApplication(t, world.event.id, { githubUsername: 'puani-etkilemez' }),
      await createApplication(t, world.event.id, { githubUsername: null }),
    ];
    const [organizer] = world.organizers as [SelectionWorld['organizers'][number]];
    await organizer.client.post(`${base(world)}/assignments/auto`);
    for (const application of [withGithub, without]) {
      const assignment = (await assignmentOf(t, application.id, organizer.id))!;
      await organizer.client.get(`${base(world)}/assignments/${assignment.id}`);
      expect((await submitScores(organizer.client, world.event.id, assignment.id, world.set, 7)).status).toBe(
        204,
      );
    }
    const created = await organizer.client.post(`${base(world)}/selection-lists`, {});
    const list = await organizer.client.get(`${base(world)}/selection-lists/${created.body.id}`);
    expect(list.body.entries.map((entry: { score: number }) => entry.score)).toEqual([70, 70]);
  });

  it('portfolyo yalnızca bağlantıdır: https ise bağlantı olarak verilir, sunucu o adrese istek atmaz', async () => {
    const { view } = await prepare(t, 'portfolyolu', 'https://portfolyo.example.test/ornek');
    const response = await view();
    expect(response.body.application.portfolioUrl).toBe('https://portfolyo.example.test/ornek');
    // Sahte GitHub sunucusuna yalnızca GitHub yolları gelir.
    expect(github.paths.every((path) => path.startsWith('/users/'))).toBe(true);
    // https olmayan adres hiç gösterilmez (ve çağrılmaz).
    const plain = await prepare(t, 'portfolyo-http', `${github.url}/portfolyo`);
    expect((await plain.view()).body.application.portfolioUrl).toBeNull();
    expect(github.paths.filter((path) => path.startsWith('/portfolyo'))).toEqual([]);
  });

  it('yönlendirme izlenmez: başka bir adrese gidilmez', async () => {
    github.mode = 'redirect';
    const { view } = await prepare(t, 'yonlendirilen');
    const response = await view();
    expect(response.status).toBe(200);
    expect(response.body.github.state).toBe('unavailable');
    expect(github.paths).not.toContain('/elsewhere');
  });

  it('bozuk ya da beklenmedik cevap "alınamadı" sayılır', async () => {
    github.mode = 'bad_json';
    const { view } = await prepare(t, 'bozuk-cevap');
    const response = await view();
    expect(response.status).toBe(200);
    expect(response.body.github).toMatchObject({ state: 'unavailable', error: 'unavailable', summary: null });
    expect(await profileRow(t, 'bozuk-cevap')).toMatchObject([
      { summary: null, fetchedAt: null, lastError: 'unavailable' },
    ]);
  });
});

describe('GitHub kesintisi, kotası ve yavaşlığı', () => {
  let t: TestApp;
  // Her sınamanın kendi devre kesicisi olsun diye uygulama her seferinde yeniden kurulur.
  beforeEach(async () => {
    t = await createTestApp({ GITHUB_API_URL: github.url });
  });
  afterEach(() => t.close());

  /** GitHub'dan bir kez veri alınır, kayıt eskitilir (24 saati geçmiş) ve GitHub bozulur. */
  async function withStaleData(username: string) {
    const scene = await prepare(t, username);
    expect((await scene.view()).body.github.state).toBe('fresh');
    await t.db
      .update(githubProfiles)
      .set({ fetchedAt: sql`now() - interval '3 days'` })
      .where(eq(githubProfiles.username, username));
    github.reset();
    return scene;
  }

  for (const [mode, error] of [
    ['down', 'unavailable'],
    ['reset', 'unavailable'],
    ['quota', 'rate_limited'],
  ] as const) {
    it(`GitHub "${mode}" iken son bilinen veri "eski veri" olarak döner, ekran açılır`, async () => {
      const scene = await withStaleData(`eski-veri-${mode}`);
      github.mode = mode;
      const response = await scene.view();
      expect(response.status).toBe(200);
      expect(response.body.application.fullName).toBe('Aday Kişi');
      expect(response.body.github).toMatchObject({
        state: 'stale',
        error,
        summary: { publicRepos: 7, followers: 12 },
      });
      // Eski verinin ne zamanki olduğu bilinir.
      expect(Date.now() - Date.parse(response.body.github.fetchedAt)).toBeGreaterThan(
        2 * 24 * 60 * 60 * 1000,
      );
      // Eksik veri puanı engellemez: değerlendirme yine gönderilebilir.
      expect(
        (
          await submitScores(
            scene.organizer.client,
            scene.world.event.id,
            scene.assignment.id,
            scene.world.set,
            8,
          )
        ).status,
      ).toBe(204);
      const [row] = await profileRow(t, `eski-veri-${mode}`);
      expect(row).toMatchObject({ lastError: error });
      expect(row?.summary).toMatchObject({ publicRepos: 7 }); // son iyi veri silinmedi
    });

    it(`GitHub "${mode}" iken hiç veri yoksa kart "alınamadı" der; 500 dönmez`, async () => {
      github.mode = mode;
      const scene = await prepare(t, `hic-veri-yok-${mode}`);
      const response = await scene.view();
      expect(response.status).toBe(200);
      expect(response.body.github).toMatchObject({
        state: 'unavailable',
        error,
        summary: null,
        fetchedAt: null,
      });
      // "Alınamadı" sıfır değil: kayıtta özet de yok, puan da yok.
      expect(await profileRow(t, `hic-veri-yok-${mode}`)).toMatchObject([{ summary: null, fetchedAt: null }]);
    });
  }

  it('bulunamayan kullanıcı gün içinde yeniden sorulmaz', async () => {
    github.mode = 'not_found';
    const scene = await prepare(t, 'olmayan-kullanici');
    const first = await scene.view();
    expect(first.body.github).toMatchObject({ state: 'unavailable', error: 'not_found' });
    expect(github.requests).toHaveLength(1);
    await scene.view();
    expect(github.requests).toHaveLength(1);
  });

  it('yavaş GitHub 3 saniyede kesilir; ekran yine açılır', async () => {
    github.mode = 'slow';
    const scene = await prepare(t, 'yavas-kullanici');
    const started = Date.now();
    const response = await scene.view();
    const elapsed = Date.now() - started;
    expect(response.status).toBe(200);
    expect(response.body.github).toMatchObject({ state: 'unavailable', error: 'unavailable' });
    expect(elapsed).toBeGreaterThanOrEqual(2900);
    expect(elapsed).toBeLessThan(8000);
  }, 20_000);

  it('art arda 3 hatadan sonra devre açılır: GitHub düzelse bile 60 saniye hiç istek atılmaz', async () => {
    github.mode = 'down';
    for (const name of ['kesici-bir', 'kesici-iki', 'kesici-uc']) {
      const scene = await prepare(t, name);
      expect((await scene.view()).status).toBe(200);
    }
    expect(github.requests).toHaveLength(3); // her biri ilk istekte düştü

    // GitHub düzeldi ama devre açık: istek gitmez, ekran yine açılır.
    github.reset('ok');
    const after = await prepare(t, 'kesici-dort');
    const response = await after.view();
    expect(response.status).toBe(200);
    expect(response.body.github).toMatchObject({ state: 'unavailable', summary: null });
    expect(github.requests).toHaveLength(0);
    // Devre açıkken veri uydurulmaz: kayıtta yalnızca "alınamadı" izi vardır.
    expect(await profileRow(t, 'kesici-dort')).toMatchObject([
      { summary: null, fetchedAt: null, lastError: 'unavailable' },
    ]);

    // Eski veri açık devrede de gösterilir.
    const known = await prepare(t, 'kesici-bilinen');
    await t.db.insert(githubProfiles).values({
      username: 'kesici-bilinen',
      summary: {
        publicRepos: 3,
        followers: 1,
        languages: { Rust: 3 },
        lastPushAt: null,
        createdAt: '2020-01-01T00:00:00Z',
      },
      fetchedAt: sql`now() - interval '5 days'`,
      lastAttemptAt: sql`now() - interval '5 days'`,
    });
    const stale = await known.view();
    expect(stale.body.github).toMatchObject({ state: 'stale', summary: { publicRepos: 3 } });
    expect(github.requests).toHaveLength(0);
  });

  it('araya giren başarı hata sayacını sıfırlar: devre açılmaz', async () => {
    github.mode = 'down';
    for (const name of ['sayac-bir', 'sayac-iki']) await (await prepare(t, name)).view();
    github.reset('ok');
    expect((await (await prepare(t, 'sayac-basari')).view()).body.github.state).toBe('fresh');
    github.reset('down');
    for (const name of ['sayac-uc', 'sayac-dort']) await (await prepare(t, name)).view();
    github.reset('ok');
    expect((await (await prepare(t, 'sayac-bes')).view()).body.github.state).toBe('fresh');
  });

  it('aynı kullanıcı için aynı anda gelen istekler tek GitHub çağrısını paylaşır', async () => {
    const scene = await prepare(t, 'es-zamanli');
    await Promise.all([scene.view(), scene.view(), scene.view()]);
    expect(github.requests).toHaveLength(2);
  });
});

describe('GitHub jetonu', () => {
  it('jeton verilmişse yalnızca ayarlı adrese Authorization olarak gider, cevapta görünmez', async () => {
    const t = await createTestApp({ GITHUB_API_URL: github.url, GITHUB_TOKEN: 'gizli-test-jetonu' });
    try {
      const { view } = await prepare(t, 'jetonlu-kullanici');
      const response = await view();
      expect(github.requests.length).toBeGreaterThan(0);
      for (const request of github.requests) {
        expect(request.headers.authorization).toBe('Bearer gizli-test-jetonu');
      }
      expect(JSON.stringify(response.body)).not.toContain('gizli-test-jetonu');
    } finally {
      await t.close();
    }
  });

  it('kapalı bir adrese (bağlantı reddedilir) gidilse de ekran açılır', async () => {
    const t = await createTestApp({ GITHUB_API_URL: 'http://127.0.0.1:1' });
    try {
      const { view } = await prepare(t, 'kapali-sunucu');
      const response = await view();
      expect(response.status).toBe(200);
      expect(response.body.github).toMatchObject({ state: 'unavailable', error: 'unavailable' });
    } finally {
      await t.close();
    }
  });
});
