import { and, eq, sql } from 'drizzle-orm';
import { request as httpRequest } from 'node:http';
import type { AddressInfo } from 'node:net';
import { setTimeout as sleep } from 'node:timers/promises';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  auditLogs,
  eventSettings,
  events,
  files,
  gameVersionFiles,
  gameVersions,
  games,
  jams,
} from '../src/db/schema/index.js';
import { FilesProcessor } from '../src/modules/files/files.processor.js';
import { GameBuildService } from '../src/modules/jam/game-build.service.js';
import { createTestApp, MALWARE_MARKER, type TestApp, waitForBlockedQueries } from './support/app.js';
import {
  createGame,
  createTeam,
  gameBody,
  gamePath,
  jamPath,
  type JamTiming,
  leaveTeam,
  setDeadlineIn,
  setJam,
} from './support/jam.js';
import { buildZip, GAME_FILES } from './support/zip.js';

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());

/** 1×1 piksellik gerçek bir PNG. */
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);
const EXE = Buffer.concat([Buffer.from('MZ'), Buffer.alloc(200, 0x90)]);
const LINK = { downloadUrl: 'https://ornek.test/oyun.zip', notes: 'İlk sürüm' };
const HOUR = 3_600_000;
const iso = (offsetMs: number) => new Date(Date.now() + offsetMs).toISOString();
const PLAY = '/api/oyunlar';

/** Yayındaki bir etkinlik, jam takvimi, iki üyeli bir takım ve takımın oyun kaydı. */
async function scenario(timing: JamTiming = 'open', options: { game?: boolean } = {}) {
  const event = await t.createEvent({ status: 'published' });
  await setJam(t, event.id, timing);
  const organizer = await t.createUser();
  await t.grant(organizer.id, event.id, 'organizer');
  const team = await createTeam(t, event.id);
  const member = team.members[0]!.client;
  const game = options.game === false ? undefined : await createGame(member, event.id);
  return {
    eventId: event.id,
    team,
    member,
    other: team.members[1]!.client,
    org: await t.signIn(organizer),
    game,
  };
}
type Scenario = Awaited<ReturnType<typeof scenario>>;

const scan = (fileId: string) => t.app.get(FilesProcessor).process({ fileId }, { isLast: false });
const unpack = (versionId: string) => t.app.get(GameBuildService).unpack({ versionId }, { isLast: false });
const versionRow = async (id: string) =>
  (await t.db.select().from(gameVersions).where(eq(gameVersions.id, id)))[0]!;
const gameRow = async (id: string) => (await t.db.select().from(games).where(eq(games.id, id)))[0]!;
const versionFiles = (versionId: string) =>
  t.db.select().from(gameVersionFiles).where(eq(gameVersionFiles.versionId, versionId));
const auditOf = (eventId: string, action: string) =>
  t.db
    .select()
    .from(auditLogs)
    .where(and(eq(auditLogs.eventId, eventId), eq(auditLogs.action, action)));

/** Zip'i yükler, taratır ve (istenirse) worker gibi açar. Sürüm kimliğini döner. */
async function uploadBuild(s: Scenario, zip: Buffer, steps: { scan?: boolean } = {}) {
  const uploaded = await s.member.upload(`${gamePath(s.eventId)}/versions/html5`, {
    name: 'oyun.zip',
    content: zip,
  });
  expect(uploaded.status, JSON.stringify(uploaded.body)).toBe(201);
  const id: string = uploaded.body.id;
  if (steps.scan !== false) {
    await scan((await versionRow(id)).buildFileId!);
    await unpack(id);
  }
  return id;
}

/** Hazır bir sürümü organizatör yayımlar. */
const publish = (s: Scenario, versionId: string) =>
  s.org.post(`/api/events/${s.eventId}/games/${s.game!.id}/publish`, { versionId });

/** Adresi olduğu gibi gönderir (fetch "/../" bölümlerini kendisi temizler). */
function rawGet(path: string) {
  const { port } = t.app.getHttpServer().address() as AddressInfo;
  return new Promise<{ status: number; headers: Record<string, string | string[] | undefined> }>(
    (resolve, reject) => {
      const request = httpRequest({ host: '127.0.0.1', port, path, method: 'GET' }, (response) => {
        response.resume();
        response.on('end', () => resolve({ status: response.statusCode ?? 0, headers: response.headers }));
      });
      request.on('error', reject);
      request.end();
    },
  );
}

const serverOrigin = () => `http://127.0.0.1:${(t.app.getHttpServer().address() as AddressInfo).port}`;

describe('jam takvimi ve süre uzatma', () => {
  it('organizatör takvimi kurar ve günceller; tema ve açıklanma zamanına dokunulmaz', async () => {
    const event = await t.createEvent({ status: 'published' });
    const organizer = await t.createUser();
    await t.grant(organizer.id, event.id, 'organizer');
    const org = await t.signIn(organizer);

    const first = await org.put(`${jamPath(event.id)}/schedule`, {
      startsAt: iso(-HOUR),
      submissionDeadline: iso(48 * HOUR),
      rules: 'Kurallar',
    });
    expect(first.status).toBe(200);
    // Tema başka bir yerde yazılır: burada yalnızca var olan değerlerin korunduğu denetlenir.
    await t.db.update(jams).set({ themeTitle: 'Gizli tema' }).where(eq(jams.eventId, event.id));
    const [before] = await t.db.select().from(jams).where(eq(jams.eventId, event.id));

    const unexplained = await org.put(`${jamPath(event.id)}/schedule`, {
      startsAt: iso(-HOUR),
      submissionDeadline: iso(72 * HOUR),
    });
    expect([unexplained.status, unexplained.body.error.code]).toEqual([400, 'VALIDATION_FAILED']);
    expect(unexplained.body.error.fields.reason).toBeDefined();

    const changed = await org.put(`${jamPath(event.id)}/schedule`, {
      startsAt: iso(-HOUR),
      submissionDeadline: iso(72 * HOUR),
      reason: 'Hakem kurulu süreyi uzattı',
    });
    expect(changed.status).toBe(200);
    const [after] = await t.db.select().from(jams).where(eq(jams.eventId, event.id));
    expect(after!.themeTitle).toBe('Gizli tema');
    expect(after!.revealAt.getTime()).toBe(before!.revealAt.getTime());
    expect(after!.rules).toBe('Kurallar'); // gönderilmeyen alan eskisini korur
    expect(after!.submissionDeadline.getTime()).toBeGreaterThan(before!.submissionDeadline.getTime());
    const audit = await auditOf(event.id, 'jam.schedule_updated');
    expect(audit).toHaveLength(2);
    expect(audit.some((row) => row.reason === 'Hakem kurulu süreyi uzattı')).toBe(true);

    const reversed = await org.put(`${jamPath(event.id)}/schedule`, {
      startsAt: iso(5 * HOUR),
      submissionDeadline: iso(HOUR),
      reason: 'Deneme',
    });
    expect([reversed.status, reversed.body.error.code]).toEqual([400, 'VALIDATION_FAILED']);
  });

  it('katılımcı takvimi değiştiremez, uzatma veremez, takibi göremez, yayımlayamaz', async () => {
    const s = await scenario();
    const body = { startsAt: iso(-HOUR), submissionDeadline: iso(HOUR) };
    expect((await s.member.put(`${jamPath(s.eventId)}/schedule`, body)).status).toBe(403);
    const extension = {
      teamId: s.team.teamId,
      newDeadline: iso(10 * HOUR),
      reason: 'Hak yok',
    };
    expect((await s.member.post(`${jamPath(s.eventId)}/extensions`, extension)).status).toBe(403);
    expect((await s.member.get(`${jamPath(s.eventId)}/submissions`)).status).toBe(403);
    expect((await s.member.post(`/api/events/${s.eventId}/games/${s.game!.id}/publish`, {})).status).toBe(
      403,
    );
  });

  it('süre uzatma yalnızca o takıma uygulanır, gerekçe ister, ileri alır ve denetim kaydı bırakır', async () => {
    const s = await scenario('open');
    const second = await createTeam(t, s.eventId);
    const url = `${jamPath(s.eventId)}/extensions`;
    const newDeadline = iso(5 * 24 * HOUR);

    const noReason = await s.org.post(url, { teamId: s.team.teamId, newDeadline, reason: '' });
    expect([noReason.status, noReason.body.error.code]).toEqual([400, 'VALIDATION_FAILED']);
    const backwards = await s.org.post(url, {
      teamId: s.team.teamId,
      newDeadline: iso(HOUR),
      reason: 'Geri alma denemesi',
    });
    expect(backwards.status).toBe(400);
    expect(backwards.body.error.fields.newDeadline).toHaveLength(1);
    const stranger = await s.org.post(url, {
      teamId: '00000000-0000-4000-8000-000000000000',
      newDeadline,
      reason: 'Olmayan takım',
    });
    expect(stranger.status).toBe(404);

    const created = await s.org.post(url, {
      teamId: s.team.teamId,
      newDeadline,
      reason: 'Ağ kesintisi yaşandı',
    });
    expect(created.status).toBe(201);

    const mine = await s.member.get(jamPath(s.eventId));
    const theirs = await second.members[0]!.client.get(jamPath(s.eventId));
    expect(mine.body.team).toMatchObject({ extended: true });
    expect(new Date(mine.body.team.deadline).getTime()).toBe(new Date(newDeadline).getTime());
    expect(theirs.body.team.extended).toBe(false);
    // Katılımcı başkasının uzatmasını ve gerekçesini görmez; organizatör hepsini görür.
    expect(mine.body.extensions).toEqual([]);
    const overview = await s.org.get(jamPath(s.eventId));
    expect(overview.body.extensions).toHaveLength(1);
    expect(overview.body.extensions[0]).toMatchObject({
      reason: 'Ağ kesintisi yaşandı',
      teamId: s.team.teamId,
    });

    const audit = await auditOf(s.eventId, 'jam.deadline_extended');
    expect(audit).toHaveLength(1);
    expect(audit[0]!.reason).toBe('Ağ kesintisi yaşandı');
  });

  it('teslim takibi: teslim etti, bekliyor, geç kaldı; süre uzatma durumu değiştirir', async () => {
    const s = await scenario('open');
    const idle = await createTeam(t, s.eventId);
    expect((await s.member.post(`${gamePath(s.eventId)}/versions/link`, LINK)).status).toBe(201);

    const states = async () => {
      const response = await s.org.get(`${jamPath(s.eventId)}/submissions`);
      expect(response.status).toBe(200);
      return Object.fromEntries(
        response.body.teams.map((row: { teamId: string; state: string }) => [row.teamId, row.state]),
      );
    };
    expect(await states()).toEqual({ [s.team.teamId]: 'submitted', [idle.teamId]: 'waiting' });

    await setJam(t, s.eventId, 'closed');
    expect(await states()).toEqual({ [s.team.teamId]: 'submitted', [idle.teamId]: 'late' });

    const extension = await s.org.post(`${jamPath(s.eventId)}/extensions`, {
      teamId: idle.teamId,
      newDeadline: iso(24 * HOUR),
      reason: 'Hastalık raporu',
    });
    expect(extension.status).toBe(201);
    expect(await states()).toEqual({ [s.team.teamId]: 'submitted', [idle.teamId]: 'waiting' });
    const tracking = await s.org.get(`${jamPath(s.eventId)}/submissions`);
    expect(tracking.body.teams.find((row: { teamId: string }) => row.teamId === idle.teamId).extended).toBe(
      true,
    );
    expect(tracking.body.summary).toMatchObject({ total: 2, submitted: 1, waiting: 1, late: 0 });
  });
});

describe('kabul testi 13: teslim süresi', () => {
  it('son tarihten sonra takım hiçbir şeyi değiştiremez; süre uzatma yalnızca o takımı açar', async () => {
    const s = await scenario('open');
    const stuck = await createTeam(t, s.eventId);
    await createGame(stuck.members[0]!.client, s.eventId, { title: 'Öteki Takımın Oyunu' });
    const version = await s.member.post(`${gamePath(s.eventId)}/versions/link`, LINK);
    expect(version.status).toBe(201);

    await setJam(t, s.eventId, 'closed');
    const url = gamePath(s.eventId);
    const attempts = [
      await s.member.put(url, gameBody({ title: 'Geç Değişiklik' })),
      await s.member.post(`${url}/versions/link`, LINK),
      await s.member.upload(`${url}/versions/html5`, { name: 'oyun.zip', content: buildZip(GAME_FILES) }),
      await s.member.upload(`${url}/screenshots`, { name: 'g.png', content: PNG }),
      await s.member.post(`${url}/versions/${version.body.id}/final`),
    ];
    for (const response of attempts) {
      expect([response.status, response.body.error.code]).toEqual([409, 'DEADLINE_PASSED']);
    }
    expect((await gameRow(s.game!.id)).title).toBe('Cam Odadaki Kedi');
    // Reddedilen yükleme kayıt bırakmaz: ne sürüm ne dosya.
    expect(await t.db.select().from(gameVersions).where(eq(gameVersions.gameId, s.game!.id))).toHaveLength(1);
    const orphans = await t.db
      .select()
      .from(files)
      .where(and(eq(files.eventId, s.eventId), eq(files.purpose, 'game_build')));
    expect(orphans).toHaveLength(0);

    await s.org.post(`${jamPath(s.eventId)}/extensions`, {
      teamId: s.team.teamId,
      newDeadline: iso(2 * HOUR),
      reason: 'Sunucu sorunu',
    });
    expect((await s.member.post(`${url}/versions/link`, LINK)).status).toBe(201);
    const closed = await stuck.members[0]!.client.post(`${url}/versions/link`, LINK);
    expect([closed.status, closed.body.error.code]).toEqual([409, 'DEADLINE_PASSED']);

    // Herkese verilen uzatma bütün takımları açar.
    await s.org.post(`${jamPath(s.eventId)}/extensions`, {
      teamId: null,
      newDeadline: iso(3 * HOUR),
      reason: 'Genel ağ sorunu',
    });
    expect((await stuck.members[0]!.client.post(`${url}/versions/link`, LINK)).status).toBe(201);
  });

  it('jam başlamadan sürüm teslim edilmez; oyun kaydı hazırlanabilir', async () => {
    const s = await scenario('upcoming');
    const url = gamePath(s.eventId);
    const early = await s.member.post(`${url}/versions/link`, LINK);
    expect([early.status, early.body.error.code]).toEqual([409, 'INVALID_STATE']);
    const zip = await s.member.upload(`${url}/versions/html5`, {
      name: 'oyun.zip',
      content: buildZip(GAME_FILES),
    });
    expect([zip.status, zip.body.error.code]).toEqual([409, 'INVALID_STATE']);
    expect((await s.member.put(url, gameBody({ description: 'Hazırlık' }))).status).toBe(200);
  });

  it('takvim yokken teslim açılmaz', async () => {
    const event = await t.createEvent({ status: 'published' });
    const team = await createTeam(t, event.id);
    const response = await team.members[0]!.client.put(gamePath(event.id), gameBody());
    expect([response.status, response.body.error.code]).toEqual([409, 'INVALID_STATE']);
  });

  it('son tarih kilit alındıktan sonra, veritabanı saatiyle denetlenir: bekleyen istek yeni tarihi görür', async () => {
    const s = await scenario('open');
    const pending = await t.db.transaction(async (tx) => {
      await tx.select().from(events).where(eq(events.id, s.eventId)).for('no key update');
      await tx
        .update(jams)
        .set({ submissionDeadline: sql`now() - interval '1 second'` })
        .where(eq(jams.eventId, s.eventId));
      const submission = s.member.post(`${gamePath(s.eventId)}/versions/link`, LINK);
      await waitForBlockedQueries(t.db, 1);
      return { submission }; // bir söz doğrudan döndürülürse transaction onu bekler ve kilit hiç bırakılmaz
    });
    const response = await pending.submission;
    expect([response.status, response.body.error.code]).toEqual([409, 'DEADLINE_PASSED']);
    expect(await t.db.select().from(gameVersions).where(eq(gameVersions.gameId, s.game!.id))).toHaveLength(0);
  });

  it('teslim anı dosyanın sunucuya ulaştığı andır: kilitte beklerken süre dolsa da yükleme geçerli sayılır', async () => {
    const s = await scenario('open');
    await setDeadlineIn(t, s.eventId, '3 seconds');
    const pending = await t.db.transaction(async (tx) => {
      await tx.select().from(events).where(eq(events.id, s.eventId)).for('no key update');
      const upload = s.member.upload(`${gamePath(s.eventId)}/versions/html5`, {
        name: 'oyun.zip',
        content: buildZip(GAME_FILES),
      });
      await waitForBlockedQueries(t.db, 1);
      await sleep(3500); // son tarih bu sırada geçer; dosya zaten ulaşmıştı
      return { upload };
    });
    const response = await pending.upload;
    expect(response.status, JSON.stringify(response.body)).toBe(201);
    const [jam] = await t.db.select().from(jams).where(eq(jams.eventId, s.eventId));
    const version = await versionRow(response.body.id);
    expect(version.submittedAt.getTime()).toBeLessThanOrEqual(jam!.submissionDeadline.getTime());
    expect(Date.now()).toBeGreaterThan(jam!.submissionDeadline.getTime());

    // Tarama süre dolduktan sonra bitse de sürüm zamanında sayılır ve kullanılabilir olur.
    await scan(version.buildFileId!);
    await unpack(version.id);
    expect((await versionRow(version.id)).status).toBe('ready');
    // Sürenin dolmasından sonra başlayan bir teslim ise reddedilir.
    const late = await s.member.post(`${gamePath(s.eventId)}/versions/link`, LINK);
    expect([late.status, late.body.error.code]).toEqual([409, 'DEADLINE_PASSED']);
  });
});

describe('kabul testi 12: yalnızca takımın etkin üyesi yazar', () => {
  it('takımdan ayrılan kişi bir sonraki istekte yetkisini kaybeder; takım arkadaşı etkilenmez', async () => {
    const s = await scenario('open');
    const url = gamePath(s.eventId);
    expect((await s.other.put(url, gameBody({ description: 'İkinci üye yazdı' }))).status).toBe(200);

    await leaveTeam(t, s.team.memberRowIds[1]!);
    const left = [
      await s.other.put(url, gameBody()),
      await s.other.post(`${url}/versions/link`, LINK),
      await s.other.upload(`${url}/screenshots`, { name: 'g.png', content: PNG }),
      await s.other.upload(`${url}/versions/html5`, { name: 'oyun.zip', content: buildZip(GAME_FILES) }),
    ];
    for (const response of left)
      expect([response.status, response.body.error.code]).toEqual([403, 'FORBIDDEN']);
    const view = await s.other.get(url);
    expect(view.status).toBe(200);
    expect(view.body.team).toBeNull();
    expect(view.body.game).toBeNull();

    expect((await s.member.post(`${url}/versions/link`, LINK)).status).toBe(201);
  });

  it('etkinlikten ayrılan katılımcı, takımsız katılımcı ve organizatör oyun kaydı yazamaz', async () => {
    const s = await scenario('open');
    const url = gamePath(s.eventId);
    expect((await s.org.put(url, gameBody())).status).toBe(403);

    const lonely = await createTeam(t, s.eventId, 1);
    await leaveTeam(t, lonely.memberRowIds[0]!);
    expect((await lonely.members[0]!.client.put(url, gameBody())).status).toBe(403);

    const withdrawn = await createTeam(t, s.eventId, 1);
    await t.db.execute(
      sql`update participants set status = 'left' where id = ${withdrawn.members[0]!.participantId}`,
    );
    expect((await withdrawn.members[0]!.client.put(url, gameBody())).status).toBe(403);
  });

  it('başka takımın sürümü ve kaydı adresle ya da kimlikle değiştirilemez', async () => {
    const s = await scenario('open');
    const rival = await createTeam(t, s.eventId);
    const rivalClient = rival.members[0]!.client;
    await createGame(rivalClient, s.eventId, { title: 'Rakip Oyun' });
    const version = await s.member.post(`${gamePath(s.eventId)}/versions/link`, LINK);
    // Rakip, kendi oyunu için kesinleştirmeye çalışırken bizim sürüm kimliğini verir.
    const stolen = await rivalClient.post(`${gamePath(s.eventId)}/versions/${version.body.id}/final`);
    expect(stolen.status).toBe(404);
    expect((await versionRow(version.body.id)).isFinal).toBe(false);
    // Katılımcı uçlarında takım kimliği yoktur: PUT yalnızca isteği yapanın takımını yazar.
    await rivalClient.put(gamePath(s.eventId), gameBody({ title: 'Rakip Güncelledi' }));
    expect((await gameRow(s.game!.id)).title).toBe('Cam Odadaki Kedi');
  });
});

describe('oyun kaydı, ekran görüntüleri ve sürümler', () => {
  it('kayıt açılır, güncellenir; adres sabit kalır; teknolojiler listeye çevrilir', async () => {
    const s = await scenario('open', { game: false });
    const empty = await s.member.get(gamePath(s.eventId));
    expect(empty.body).toMatchObject({ game: null, team: { id: s.team.teamId }, phase: 'open' });

    const created = await createGame(s.member, s.eventId, { title: 'Kedi Macerası!' });
    expect(created.slug).toMatch(/^kedi-macerasi-[0-9a-f]{8}$/);
    const updated = await s.other.put(
      gamePath(s.eventId),
      gameBody({ title: 'Yeni Ad', videoUrl: 'https://ornek.test/v' }),
    );
    expect(updated.body.slug).toBe(created.slug);
    const view = await s.member.get(gamePath(s.eventId));
    expect(view.body.game).toMatchObject({
      title: 'Yeni Ad',
      technologies: ['TypeScript', 'Phaser', 'Aseprite'],
      videoUrl: 'https://ornek.test/v',
    });
    expect(view.body.game.members).toHaveLength(2);

    const invalid = await s.member.put(
      gamePath(s.eventId),
      gameBody({ title: 'a', sourceUrl: 'http://güvensiz.test' }),
    );
    expect([invalid.status, invalid.body.error.code]).toEqual([400, 'VALIDATION_FAILED']);
    expect(Object.keys(invalid.body.error.fields).sort()).toEqual(['sourceUrl', 'title']);
  });

  it('ekran görüntüsü taranır, sınırı aşılamaz, kaldırılınca bağı kopar', async () => {
    const s = await scenario('open');
    const url = `${gamePath(s.eventId)}/screenshots`;
    const first = await s.member.upload(url, { name: 'ekran.png', content: PNG });
    expect(first.status, JSON.stringify(first.body)).toBe(201);
    expect(first.body.status).toBe('quarantined');
    const exe = await s.member.upload(url, { name: 'ekran.png', content: EXE });
    expect([exe.status, exe.body.error.code]).toEqual([422, 'FILE_REJECTED']);

    await scan(first.body.fileId);
    const view = await s.member.get(gamePath(s.eventId));
    expect(view.body.game.screenshots).toEqual([{ fileId: first.body.fileId, position: 0, status: 'clean' }]);

    for (let index = 1; index < 8; index++) {
      expect((await s.member.upload(url, { name: 'ekran.png', content: PNG })).status).toBe(201);
    }
    const ninth = await s.member.upload(url, { name: 'ekran.png', content: PNG });
    expect([ninth.status, ninth.body.error.code]).toEqual([409, 'CONFLICT']);

    expect((await s.member.delete(`${url}/${first.body.fileId}`)).status).toBe(200);
    expect((await s.member.delete(`${url}/${first.body.fileId}`)).status).toBe(404);
    const after = await s.member.get(gamePath(s.eventId));
    expect(after.body.game.screenshots).toHaveLength(7);
  });

  it('sürümler ayrı kayıttır, numaralanır; kesin sürüm tektir; geçersiz sürüm kesinleştirilemez', async () => {
    const s = await scenario('open');
    const url = gamePath(s.eventId);
    const one = await s.member.post(`${url}/versions/link`, LINK);
    const two = await s.member.post(`${url}/versions/link`, { ...LINK, notes: 'Düzeltme' });
    expect([one.body.version, two.body.version]).toEqual([1, 2]);

    expect((await s.member.post(`${url}/versions/${one.body.id}/final`)).status).toBe(200);
    expect((await s.member.post(`${url}/versions/${two.body.id}/final`)).status).toBe(200);
    expect((await versionRow(one.body.id)).isFinal).toBe(false);
    expect((await versionRow(two.body.id)).isFinal).toBe(true);

    await t.db.update(gameVersions).set({ status: 'invalid' }).where(eq(gameVersions.id, one.body.id));
    const blocked = await s.member.post(`${url}/versions/${one.body.id}/final`);
    expect([blocked.status, blocked.body.error.code]).toEqual([409, 'INVALID_STATE']);

    const insecure = await s.member.post(`${url}/versions/link`, {
      downloadUrl: 'http://ornek.test/oyun.zip',
    });
    expect([insecure.status, insecure.body.error.code]).toEqual([400, 'VALIDATION_FAILED']);
    const view = await s.member.get(url);
    expect(view.body.game.versions.map((row: { version: number }) => row.version)).toEqual([2, 1]);
  });

  it('zip olmayan dosya sürüm olarak kabul edilmez; kayıt açılmadan zip yüklenemez', async () => {
    const s = await scenario('open');
    const fake = await s.member.upload(`${gamePath(s.eventId)}/versions/html5`, {
      name: 'oyun.zip',
      content: EXE,
    });
    expect([fake.status, fake.body.error.code]).toEqual([422, 'FILE_REJECTED']);
    const renamed = await s.member.upload(`${gamePath(s.eventId)}/versions/html5`, {
      name: 'oyun.png',
      content: PNG,
    });
    expect(renamed.status).toBe(422);

    const bare = await scenario('open', { game: false });
    const noGame = await bare.member.upload(`${gamePath(bare.eventId)}/versions/html5`, {
      name: 'oyun.zip',
      content: buildZip(GAME_FILES),
    });
    expect([noGame.status, noGame.body.error.code]).toEqual([409, 'INVALID_STATE']);
  });
});

describe("kabul testi 23: HTML5 oyun zip'i", () => {
  it('temiz zip taranır, worker açar, sürüm hazır olur; tarama bitmeden açılmaz', async () => {
    const s = await scenario('open');
    const id = await uploadBuild(s, buildZip(GAME_FILES), { scan: false });
    expect((await versionRow(id)).status).toBe('processing');
    // Tarama bitmeden worker işi çağrılsa bile hiçbir şey açılmaz.
    await unpack(id);
    expect((await versionRow(id)).status).toBe('processing');
    expect(await versionFiles(id)).toHaveLength(0);

    await scan((await versionRow(id)).buildFileId!);
    await unpack(id);
    const ready = await versionRow(id);
    expect([ready.status, ready.isPlayableInBrowser, ready.statusDetail]).toEqual(['ready', true, null]);
    const rows = await versionFiles(id);
    expect(rows.map((row) => row.path).sort()).toEqual(GAME_FILES.map((entry) => entry.name).sort());
    // İkinci çağrı (kuyruğun yeniden denemesi) hiçbir şeyi çoğaltmaz.
    await unpack(id);
    expect(await versionFiles(id)).toHaveLength(GAME_FILES.length);
  });

  it('tek üst klasörlü zip kökten sunulur', async () => {
    const s = await scenario('open');
    const id = await uploadBuild(
      s,
      buildZip(GAME_FILES.map((entry) => ({ ...entry, name: `oyunum/${entry.name}` }))),
    );
    const paths = (await versionFiles(id)).map((row) => row.path);
    expect(paths).toContain('index.html');
    expect(paths).toContain('js/oyun.js');
  });

  it('tarama zararlı bulursa sürüm geçersiz olur, kesinleştirme kalkar, hiçbir şey açılmaz', async () => {
    const s = await scenario('open');
    const zip = buildZip([...GAME_FILES, { name: 'notlar.txt', data: MALWARE_MARKER, method: 0 }]);
    const uploaded = await s.member.upload(`${gamePath(s.eventId)}/versions/html5`, {
      name: 'oyun.zip',
      content: zip,
    });
    expect(uploaded.status).toBe(201);
    await s.member.post(`${gamePath(s.eventId)}/versions/${uploaded.body.id}/final`);
    expect((await versionRow(uploaded.body.id)).isFinal).toBe(true);

    const version = await versionRow(uploaded.body.id);
    await scan(version.buildFileId!);
    await unpack(version.id);
    const rejected = await versionRow(version.id);
    expect([rejected.status, rejected.isFinal, rejected.isPlayableInBrowser]).toEqual([
      'invalid',
      false,
      false,
    ]);
    expect(rejected.statusDetail).toContain('zararlı');
    expect(await versionFiles(version.id)).toHaveLength(0);
    const [file] = await t.db.select().from(files).where(eq(files.id, version.buildFileId!));
    expect(file!.status).toBe('rejected');
  });

  it.each([
    ['zip-slip ("../" yolu)', [...GAME_FILES, { name: '../../disari.txt', data: 'x' }], 'yol'],
    ['mutlak yol', [...GAME_FILES, { name: '/etc/passwd', data: 'x' }], 'yol'],
    ['sembolik bağ', [...GAME_FILES, { name: 'bag', data: '/etc/passwd', unixMode: 0o120777 }], 'bağ'],
    ['index.html yok', [{ name: 'oyun.js', data: 'x' }], 'index.html'],
  ])('kural dışı zip (%s) açılmaz, sürüm geçersiz olur ve nedeni yazılır', async (_name, entries, hint) => {
    const s = await scenario('open');
    const id = await uploadBuild(s, buildZip(entries));
    const row = await versionRow(id);
    expect(row.status).toBe('invalid');
    expect(row.statusDetail?.toLowerCase()).toContain(hint);
    expect(await versionFiles(id)).toHaveLength(0);
    const view = await s.member.get(gamePath(s.eventId));
    expect(view.body.game.versions[0]).toMatchObject({ status: 'invalid', statusDetail: row.statusDetail });
  });

  it('zip bombası (aşırı sıkıştırma oranı ve çok sayıda dosya) açılmaz', async () => {
    const s = await scenario('open');
    const bomb = buildZip([...GAME_FILES, { name: 'sifir.bin', data: Buffer.alloc(8 * 1024 * 1024) }]);
    const bombId = await uploadBuild(s, bomb);
    const row = await versionRow(bombId);
    expect(row.status).toBe('invalid');
    expect(row.statusDetail).toBeTruthy();
    expect(await versionFiles(bombId)).toHaveLength(0);

    const many = buildZip([
      ...GAME_FILES,
      ...Array.from({ length: 1600 }, (_, index) => ({
        name: `dosya/${index}.txt`,
        data: `${index}`,
        method: 0 as const,
      })),
    ]);
    const manyId = await uploadBuild(s, many);
    expect((await versionRow(manyId)).status).toBe('invalid');
    expect(await versionFiles(manyId)).toHaveLength(0);
  });
});

describe('kabul testi 23: oyun yolu (camlı oda)', () => {
  /** Yayımlanmış bir oyun: hazır sürüm + organizatör onayı. */
  async function published() {
    const s = await scenario('open');
    const versionId = await uploadBuild(s, buildZip(GAME_FILES));
    const response = await publish(s, versionId);
    expect(response.status, JSON.stringify(response.body)).toBe(200);
    return { ...s, versionId };
  }

  const expectSandbox = (headers: Headers) => {
    expect(headers.get('content-security-policy')).toBe('sandbox allow-scripts');
    expect(headers.get('x-content-type-options')).toBe('nosniff');
    expect(headers.get('cross-origin-resource-policy')).toBe('cross-origin');
    expect(headers.get('referrer-policy')).toBe('no-referrer');
  };

  it('her yanıt (dosya, hata, yönlendirme) CSP sandbox ve nosniff başlığını taşır; allow-same-origin yoktur', async () => {
    const s = await published();
    const anonymous = t.client();
    const base = `${PLAY}/${s.versionId}`;

    const html = await anonymous.get(`${base}/index.html`);
    expect(html.status).toBe(200);
    expectSandbox(html.headers);
    expect(html.headers.get('content-security-policy')).not.toContain('allow-same-origin');
    expect(html.bytes.toString()).toContain('<script src="js/oyun.js">');

    const failures = [
      await anonymous.get(`${base}/yok.js`), // olmayan dosya
      await anonymous.get(`${PLAY}/00000000-0000-4000-8000-000000000000/index.html`), // olmayan sürüm
      await anonymous.get(`${PLAY}/uuid-degil/index.html`), // bozuk sürüm kimliği
      await anonymous.get(`${base}/..%2f..%2fetc%2fpasswd`), // yol kaçışı
    ];
    expect(failures.map((response) => response.status)).toEqual([404, 404, 400, 400]);
    for (const response of failures) expectSandbox(response.headers);

    // Oyunun kökü (eğik çizgili ve çizgisiz) giriş sayfasına yönlendirilir; yönlendirme de başlıkları taşır.
    const root = await anonymous.get(`${base}/`);
    expect(root.status).toBe(200); // fetch yönlendirmeyi izler: index.html gelir
    expect(root.bytes.equals(html.bytes)).toBe(true);
    for (const [path, target] of [
      [`${base}/`, 'index.html'],
      [base, `${s.versionId}/index.html`],
    ] as const) {
      const redirect = await fetch(serverOrigin() + path, { redirect: 'manual' });
      expect([redirect.status, redirect.headers.get('location')], path).toEqual([308, target]);
      expectSandbox(redirect.headers);
    }
  });

  it('içerik türü uzantıdan gelir; bilinmeyen uzantı octet-stream olur; önbellek kısadır', async () => {
    const s = await published();
    const base = `${PLAY}/${s.versionId}`;
    const types: Record<string, string | null> = {};
    for (const path of ['index.html', 'js/oyun.js', 'stil.css', 'sprite.png', 'veri.bin']) {
      const response = await t.client().get(`${base}/${path}`);
      expect(response.status, path).toBe(200);
      expectSandbox(response.headers);
      expect(response.headers.get('cache-control')).toBe('public, max-age=120');
      types[path] = response.headers.get('content-type');
    }
    expect(types).toEqual({
      'index.html': 'text/html; charset=utf-8',
      'js/oyun.js': 'text/javascript; charset=utf-8',
      'stil.css': 'text/css; charset=utf-8',
      'sprite.png': 'image/png',
      'veri.bin': 'application/octet-stream',
    });
  });

  it('yol kaçışı denemeleri dosya sistemine ulaşmaz: 400 ya da 404', async () => {
    const s = await published();
    const base = `${PLAY}/${s.versionId}`;
    for (const path of [
      '..%2f..%2fpackage.json',
      '%2e%2e%2f%2e%2e%2fpackage.json',
      '..%5c..%5cpackage.json',
      '%2fetc%2fpasswd',
      'js%2f..%2f..%2fx',
      'index.html%00.png',
      'C%3A%5Cwindows%5Cwin.ini',
    ]) {
      const response = await t.client().get(`${base}/${path}`);
      expect([400, 404], path).toContain(response.status);
      expectSandbox(response.headers);
    }
    // İstemcinin düzeltmediği ham "../" bölümleri (fetch bunları kendi başına temizler, bu yüzden ham istek).
    for (const raw of [`${base}/../../package.json`, `${base}/js/../../x`, `${base}//index.html`]) {
      const response = await rawGet(raw);
      expect([400, 404], raw).toContain(response.status);
      expect(response.headers['content-security-policy'], raw).toBe('sandbox allow-scripts');
    }
  });

  it('yalnızca yayımlanmış sürüm sunulur; yayından kaldırınca 404, arşivde oynanır, taslak etkinlikte oynanmaz', async () => {
    const s = await scenario('open');
    const versionId = await uploadBuild(s, buildZip(GAME_FILES));
    const url = `${PLAY}/${versionId}/index.html`;
    // Hazır ama organizatör onaylamamış: oynatılamaz.
    expect((await t.client().get(url)).status).toBe(404);

    expect((await publish(s, versionId)).status).toBe(200);
    expect((await t.client().get(url)).status).toBe(200);

    const off = await s.org.post(`/api/events/${s.eventId}/games/${s.game!.id}/unpublish`);
    expect(off.status).toBe(200);
    const gone = await t.client().get(url);
    expect(gone.status).toBe(404);
    expectSandbox(gone.headers);

    expect((await publish(s, versionId)).status).toBe(200);
    await t.db.update(events).set({ status: 'draft' }).where(eq(events.id, s.eventId));
    expect((await t.client().get(url)).status).toBe(404);
    await t.db.update(events).set({ status: 'archived' }).where(eq(events.id, s.eventId));
    expect((await t.client().get(url)).status).toBe(200);
  });

  it('sunucuda hiçbir şey çalıştırılmaz: betik ve sayfalar olduğu gibi, yalnızca veri olarak iner', async () => {
    const s = await scenario('open');
    const zip = buildZip([
      { name: 'index.html', data: '<script>1</script>' },
      { name: 'yurut.php', data: '<?php echo 1 + 1;' },
    ]);
    const versionId = await uploadBuild(s, zip);
    await publish(s, versionId);
    const php = await t.client().get(`${PLAY}/${versionId}/yurut.php`);
    expect(php.status).toBe(200);
    expect(php.bytes.toString()).toBe('<?php echo 1 + 1;');
    expect(php.headers.get('content-type')).toBe('application/octet-stream');
  });
});

describe('yayın onayı ve herkese açık oyun sayfası', () => {
  it('yayımlamak organizatöre aittir; yalnızca hazır sürüm ve yayındaki etkinlik için olur', async () => {
    const s = await scenario('open');
    const link = await s.member.post(`${gamePath(s.eventId)}/versions/link`, LINK);
    const processing = await uploadBuild(s, buildZip(GAME_FILES), { scan: false });
    const path = `/api/events/${s.eventId}/games/${s.game!.id}`;

    expect((await s.member.post(`${path}/publish`, { versionId: link.body.id })).status).toBe(403);
    const early = await s.org.post(`${path}/publish`, { versionId: processing });
    expect([early.status, early.body.error.code]).toEqual([409, 'INVALID_STATE']);
    const alien = await s.org.post(`${path}/publish`, { versionId: '00000000-0000-4000-8000-000000000000' });
    expect(alien.status).toBe(404);

    expect((await s.org.post(`${path}/publish`, { versionId: link.body.id })).status).toBe(200);
    const detail = await s.org.get(path);
    expect(detail.body.game).toMatchObject({ status: 'published' });
    expect(detail.body.game.versions.filter((row: { isPublished: boolean }) => row.isPublished)).toHaveLength(
      1,
    );

    // Yeni sürüm yayımlanınca eskisi bırakılır: tek yayındaki sürüm olur.
    const second = await s.member.post(`${gamePath(s.eventId)}/versions/link`, { ...LINK, notes: 'v2' });
    expect((await s.org.post(`${path}/publish`, { versionId: second.body.id })).status).toBe(200);
    expect((await versionRow(link.body.id)).isPublished).toBe(false);
    expect((await versionRow(second.body.id)).isPublished).toBe(true);

    await t.db.update(events).set({ status: 'draft' }).where(eq(events.id, s.eventId));
    const draft = await s.org.post(`${path}/publish`, { versionId: link.body.id });
    expect([draft.status, draft.body.error.code]).toEqual([409, 'INVALID_STATE']);
    expect(await auditOf(s.eventId, 'game.published')).toHaveLength(2);
  });

  it('herkese açık sayfa yalnızca yayımlanan oyunu gösterir; üye adları maskelidir; taslak görünmez', async () => {
    const s = await scenario('open');
    const hidden = await createTeam(t, s.eventId);
    await createGame(hidden.members[0]!.client, s.eventId, { title: 'Gizli Taslak' });
    const shot = await s.member.upload(`${gamePath(s.eventId)}/screenshots`, { name: 'g.png', content: PNG });
    await scan(shot.body.fileId);
    const versionId = await uploadBuild(s, buildZip(GAME_FILES));
    const [event] = await t.db.select().from(events).where(eq(events.id, s.eventId));
    const list = `/api/public/events/${event!.slug}/games`;

    expect((await t.client().get(list)).body.games).toEqual([]);
    expect((await t.client().get(`${list}/${s.game!.slug}`)).status).toBe(404);

    await publish(s, versionId);
    const listed = await t.client().get(list);
    expect(listed.status).toBe(200);
    expect(listed.body.games).toHaveLength(1);
    expect(listed.body.games[0]).toMatchObject({
      title: 'Cam Odadaki Kedi',
      slug: s.game!.slug,
      coverFileId: shot.body.fileId,
      playable: true,
    });

    const detail = await t.client().get(`${list}/${s.game!.slug}`);
    expect(detail.status).toBe(200);
    expect(detail.body.version.playUrl).toBe(`/oyunlar/${versionId}/index.html`);
    expect(detail.body.screenshots).toEqual([{ fileId: shot.body.fileId }]);
    expect(detail.body.members.map((row: { name: string }) => row.name)).toEqual([
      'Te*** Ki***',
      'Te*** Ki***',
    ]);
    const everything = JSON.stringify(detail.body);
    expect(everything).not.toContain('Test Kişisi');
    expect(everything).not.toContain('@ornek.test');
    expect((await t.client().get(`/api/public/files/${shot.body.fileId}`)).status).toBe(200);

    await t.db.update(events).set({ status: 'draft' }).where(eq(events.id, s.eventId));
    expect((await t.client().get(list)).status).toBe(404);
    await t.db.update(events).set({ status: 'published' }).where(eq(events.id, s.eventId));
    await s.org.post(`/api/events/${s.eventId}/games/${s.game!.id}/unpublish`);
    expect((await t.client().get(list)).body.games).toEqual([]);
    expect((await t.client().get(`${list}/${s.game!.slug}`)).status).toBe(404);
    expect((await t.client().get(`${list}/Gecersiz_Ad`)).status).toBe(404);
  });

  it('indirme bağlantısı olan sürümde oyna adresi yoktur', async () => {
    const s = await scenario('open');
    const link = await s.member.post(`${gamePath(s.eventId)}/versions/link`, LINK);
    await publish(s, link.body.id);
    const [event] = await t.db.select().from(events).where(eq(events.id, s.eventId));
    const detail = await t.client().get(`/api/public/events/${event!.slug}/games/${s.game!.slug}`);
    expect(detail.body.version).toMatchObject({ playUrl: null, downloadUrl: LINK.downloadUrl });
  });
});

it('oyun zip sınırı etkinlik ayarından gelir ve eski büyük değerler 50 MB ile sınırlanır', async () => {
  const s = await scenario();
  const mib = 1024 * 1024;
  const settings = '/api/events/' + s.eventId + '/settings';
  const path = gamePath(s.eventId);
  await t.db
    .update(eventSettings)
    .set({ maxGameBuildBytes: 200 * mib })
    .where(eq(eventSettings.eventId, s.eventId));
  expect((await s.member.get(path)).body.limits.maxBuildBytes).toBe(50 * mib);
  expect((await s.org.get(settings + '-overview')).body.settings.maxGameBuildMb).toBe(50);
  expect((await s.org.patch(settings, { maxGameBuildMb: 51 })).status).toBe(400);
  expect((await s.org.patch(settings, { maxGameBuildMb: 1 })).status).toBe(204);
  expect((await s.member.get(path)).body.limits.maxBuildBytes).toBe(mib);

  const zip = buildZip(GAME_FILES);
  const tooBig = Buffer.concat([zip, Buffer.alloc(mib)]);
  const rejected = await s.member.upload(path + '/versions/html5', { name: 'oyun.zip', content: tooBig });
  expect([rejected.status, rejected.body.error.code]).toEqual([413, 'PAYLOAD_TOO_LARGE']);
  expect(rejected.body.error.message).toContain('1 MB');
  expect((await s.member.get(path)).body.game.versions).toHaveLength(0);
  await uploadBuild(s, zip, { scan: false });
});
