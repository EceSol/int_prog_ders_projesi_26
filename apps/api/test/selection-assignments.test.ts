import { and, eq, inArray } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  applications,
  applicationStatusHistory,
  auditLogs,
  evaluationScores,
  evaluatorAssignments,
  eventRoles,
  eventStages,
  events,
} from '../src/db/schema/index.js';
import { createTestApp, type TestApp, waitForBlockedQueries } from './support/app.js';
import {
  activateSet,
  assignmentOf,
  createApplication,
  type SelectionWorld,
  setApplicationStage,
  setupSelection,
  submitScores,
} from './support/selection-fixtures.js';

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());

type Organizer = SelectionWorld['organizers'][number];

const base = (world: SelectionWorld) => `/api/events/${world.event.id}`;
const rowsOf = (applicationId: string) =>
  t.db.select().from(evaluatorAssignments).where(eq(evaluatorAssignments.applicationId, applicationId));

describe('otomatik atama', () => {
  it('başvuru dönemi bitmeden reddedilir; takvim yoksa da reddedilir', async () => {
    const world = await setupSelection(t, { organizers: 2 });
    const application = await createApplication(t, world.event.id);
    const [{ client }] = world.organizers as [Organizer];
    for (const stage of ['open', 'none'] as const) {
      await setApplicationStage(t, world.event.id, stage);
      const response = await client.post(`${base(world)}/assignments/auto`);
      expect([response.status, response.body.error.code], stage).toEqual([409, 'INVALID_STATE']);
    }
    expect(await rowsOf(application.id)).toHaveLength(0);
    await setApplicationStage(t, world.event.id, 'ended');
    expect((await client.post(`${base(world)}/assignments/auto`)).status).toBe(200);
  });

  it('doğrulanmış başvuru değerlendirmeye alınır, geçiş kaydı ve denetim kaydı yazılır', async () => {
    const world = await setupSelection(t, { organizers: 2 });
    const verified = await createApplication(t, world.event.id, { status: 'verified' });
    const submitted = await createApplication(t, world.event.id, { status: 'submitted' });
    const draft = await createApplication(t, world.event.id, { status: 'draft' });
    const [{ client, id: organizerId }] = world.organizers as [Organizer];

    const response = await client.post(`${base(world)}/assignments/auto`);
    expect(response.body).toEqual({ assigned: 2, applications: 1, unfilled: 0 });
    const statuses = await t.db
      .select({ id: applications.id, status: applications.status })
      .from(applications)
      .where(inArray(applications.id, [verified.id, submitted.id, draft.id]));
    expect(Object.fromEntries(statuses.map((row) => [row.id, row.status]))).toEqual({
      [verified.id]: 'in_review',
      [submitted.id]: 'submitted',
      [draft.id]: 'draft',
    });
    expect(await rowsOf(submitted.id)).toHaveLength(0);
    const [history] = await t.db
      .select()
      .from(applicationStatusHistory)
      .where(eq(applicationStatusHistory.applicationId, verified.id));
    expect(history).toMatchObject({ fromStatus: 'verified', toStatus: 'in_review', actorId: organizerId });
    const logs = await t.db.select().from(auditLogs).where(eq(auditLogs.eventId, world.event.id));
    expect(logs.map((log) => log.action)).toEqual(['assignment.auto_created']);
  });

  it('gerekli sayıda, yük dengeli atar; ikinci çağrı yeni atama yapmaz', async () => {
    const world = await setupSelection(t, { organizers: 3, required: 2 });
    for (let index = 0; index < 3; index++) await createApplication(t, world.event.id);
    const [{ client }] = world.organizers as [Organizer];

    expect((await client.post(`${base(world)}/assignments/auto`)).body.assigned).toBe(6);
    const rows = await t.db
      .select()
      .from(evaluatorAssignments)
      .where(eq(evaluatorAssignments.eventId, world.event.id));
    const perPerson = new Map<string, number>();
    const perApplication = new Map<string, Set<string>>();
    for (const row of rows) {
      perPerson.set(row.evaluatorId, (perPerson.get(row.evaluatorId) ?? 0) + 1);
      const people = perApplication.get(row.applicationId) ?? new Set<string>();
      people.add(row.evaluatorId);
      perApplication.set(row.applicationId, people);
    }
    expect([...perPerson.values()]).toEqual([2, 2, 2]);
    expect([...perApplication.values()].map((people) => people.size)).toEqual([2, 2, 2]);
    expect((await client.post(`${base(world)}/assignments/auto`)).body.assigned).toBe(0);
  });

  it('en az bekleyen işi olan organizatörü seçer', async () => {
    const world = await setupSelection(t, { organizers: 3, required: 1 });
    const [a, b, c] = world.organizers as [Organizer, Organizer, Organizer];
    // a ve b'nin ellerinde iş var; yeni başvuru c'ye gitmeli.
    const old = [await createApplication(t, world.event.id), await createApplication(t, world.event.id)];
    await a.client.post(`${base(world)}/assignments`, { applicationId: old[0]!.id, evaluatorId: a.id });
    await a.client.post(`${base(world)}/assignments`, { applicationId: old[1]!.id, evaluatorId: b.id });
    const fresh = await createApplication(t, world.event.id);
    await a.client.post(`${base(world)}/assignments/auto`);
    expect((await rowsOf(fresh.id)).map((row) => row.evaluatorId)).toEqual([c.id]);
  });

  it('organizatör yetmezse yeterince atar, eksiği bildirir', async () => {
    const world = await setupSelection(t, { organizers: 1, required: 2 });
    await createApplication(t, world.event.id);
    const response = await world.organizers[0]!.client.post(`${base(world)}/assignments/auto`);
    expect(response.body).toEqual({ assigned: 1, applications: 1, unfilled: 1 });
  });

  it('hesabı etkin olmayan organizatör değerlendirici olmaz', async () => {
    const world = await setupSelection(t, { organizers: 1, required: 1 });
    const pending = await t.createUser({ status: 'pending' });
    await t.grant(pending.id, world.event.id, 'organizer');
    const application = await createApplication(t, world.event.id);
    await world.organizers[0]!.client.post(`${base(world)}/assignments/auto`);
    expect((await rowsOf(application.id)).map((row) => row.evaluatorId)).toEqual([world.organizers[0]!.id]);
  });

  for (const [name, lockTarget] of [
    ['etkinlik satırı', 'event'],
    ['başvuru aşaması satırı', 'stage'],
  ] as const) {
    it(`aynı anda iki otomatik atama fazla değerlendirici atamaz (${name} kilitliyken)`, async () => {
      const world = await setupSelection(t, { organizers: 3, required: 2 });
      const people = [];
      for (let index = 0; index < 5; index++) people.push(await createApplication(t, world.event.id));
      const [a, b] = world.organizers as [Organizer, Organizer];

      let calls: Promise<{ status: number; body: { assigned: number } }[]> | undefined;
      await t.db.transaction(async (tx) => {
        // Kilidi test tutar; iki istek de ona takılana kadar beklenir, bırakınca birlikte devam eder.
        if (lockTarget === 'event') {
          await tx.select().from(events).where(eq(events.id, world.event.id)).for('no key update');
        } else {
          await tx.select().from(eventStages).where(eq(eventStages.eventId, world.event.id)).for('update');
        }
        calls = Promise.all([
          a.client.post(`${base(world)}/assignments/auto`),
          b.client.post(`${base(world)}/assignments/auto`),
        ]);
        await waitForBlockedQueries(t.db, 2);
      });
      const results = await calls!;
      expect(results.map((result) => result.status)).toEqual([200, 200]);
      // Biri bütün atamaları yapar, öteki birincinin sonucunu görüp yeni atama yapmaz.
      expect(results.map((result) => result.body.assigned).sort((x, y) => x - y)).toEqual([0, 10]);

      for (const application of people) {
        const rows = await rowsOf(application.id);
        expect(rows).toHaveLength(2);
        expect(new Set(rows.map((row) => row.evaluatorId)).size).toBe(2);
      }
    });
  }
});

describe('elle atama', () => {
  it('başvuruyu değerlendirmeye alır; kural ihlalleri reddedilir', async () => {
    const world = await setupSelection(t, { organizers: 3, required: 2 });
    const [a, b, c] = world.organizers as [Organizer, Organizer, Organizer];
    const application = await createApplication(t, world.event.id, { status: 'verified' });
    const assign = (applicationId: string, evaluatorId: string) =>
      a.client.post(`${base(world)}/assignments`, { applicationId, evaluatorId });

    const created = await assign(application.id, b.id);
    expect(created.status).toBe(201);
    const [row] = await t.db.select().from(applications).where(eq(applications.id, application.id));
    expect(row?.status).toBe('in_review');

    const duplicate = await assign(application.id, b.id);
    expect([duplicate.status, duplicate.body.error.code]).toEqual([409, 'CONFLICT']);
    expect((await assign(application.id, c.id)).status).toBe(201);
    // Gerekli sayı (2) doldu.
    const extra = await assign(application.id, a.id);
    expect([extra.status, extra.body.error.code]).toEqual([409, 'INVALID_STATE']);
    expect(await rowsOf(application.id)).toHaveLength(2);

    const notYet = await createApplication(t, world.event.id, { status: 'submitted' });
    expect((await assign(notYet.id, a.id)).status).toBe(409);
  });

  it('başka etkinliğin başvurusu ya da organizatör olmayan değerlendirici bulunamadı döner', async () => {
    const world = await setupSelection(t, { organizers: 1 });
    const other = await setupSelection(t, { organizers: 1 });
    const mine = await createApplication(t, world.event.id);
    const foreign = await createApplication(t, other.event.id);
    const jury = await t.createUser();
    await t.grant(jury.id, world.event.id, 'jury');
    const [{ client, id }] = world.organizers as [Organizer];
    const assign = (applicationId: string, evaluatorId: string) =>
      client.post(`${base(world)}/assignments`, { applicationId, evaluatorId });

    expect((await assign(foreign.id, id)).status).toBe(404);
    expect((await assign(mine.id, jury.id)).status).toBe(404);
    expect((await assign(mine.id, other.organizers[0]!.id)).status).toBe(404);
    expect((await assign('bozuk', id)).status).toBe(400);
    expect(await rowsOf(foreign.id)).toHaveLength(0);
  });

  it('başvuru dönemi bitmeden elle de atanamaz', async () => {
    const world = await setupSelection(t, { organizers: 1 });
    const application = await createApplication(t, world.event.id);
    await setApplicationStage(t, world.event.id, 'open');
    const response = await world.organizers[0]!.client.post(`${base(world)}/assignments`, {
      applicationId: application.id,
      evaluatorId: world.organizers[0]!.id,
    });
    expect(response.status).toBe(409);
  });
});

describe('puanlama', () => {
  async function scene() {
    const world = await setupSelection(t, { organizers: 2, required: 2 });
    const application = await createApplication(t, world.event.id, {
      status: 'verified',
      fullName: 'Deniz Aday',
    });
    await world.organizers[0]!.client.post(`${base(world)}/assignments/auto`);
    const [a, b] = world.organizers as [Organizer, Organizer];
    const mine = (await assignmentOf(t, application.id, a.id))!;
    const theirs = (await assignmentOf(t, application.id, b.id))!;
    const [first, second] = world.set.criteria as [
      (typeof world.set.criteria)[number],
      (typeof world.set.criteria)[number],
    ];
    return { world, application, a, b, mine, theirs, first, second };
  }

  it('taslak puan ve özel not kaydedilir, ekranda geri gelir', async () => {
    const { world, a, mine, first } = await scene();
    const save = await a.client.request('PUT', `${base(world)}/assignments/${mine.id}/scores`, {
      scores: { [first.id]: 7 },
      privateNote: '  Portfolyo iyi ama deneyim az.  ',
    });
    expect(save.status).toBe(204);
    const detail = await a.client.get(`${base(world)}/assignments/${mine.id}`);
    expect(detail.status).toBe(200);
    expect(detail.body).toMatchObject({
      status: 'pending',
      privateNote: 'Portfolyo iyi ama deneyim az.',
      scores: { [first.id]: 7 },
      current: true,
    });
    // Taslak yeniden yazılabilir.
    await a.client.request('PUT', `${base(world)}/assignments/${mine.id}/scores`, {
      scores: { [first.id]: 4 },
      privateNote: '',
    });
    expect((await a.client.get(`${base(world)}/assignments/${mine.id}`)).body.scores).toEqual({
      [first.id]: 4,
    });
  });

  it('aralık dışı puan ve başka kümenin ölçütü reddedilir', async () => {
    const { world, a, mine, first } = await scene();
    const put = (scores: Record<string, number>) =>
      a.client.request('PUT', `${base(world)}/assignments/${mine.id}/scores`, { scores, privateNote: '' });
    for (const value of [-1, 11]) {
      const response = await put({ [first.id]: value });
      expect([response.status, response.body.error.code], String(value)).toEqual([400, 'VALIDATION_FAILED']);
    }
    const outOfRange = await put({ [first.id]: 11 });
    expect(outOfRange.body.error.fields[`scores.${first.id}`]).toContain('Puan 0 ile 10 arasında olmalı');
    expect((await put({ [first.id]: 5.5 })).status).toBe(400);
    expect((await put({ [randomUUID()]: 5 })).status).toBe(400);
    expect(
      await t.db.select().from(evaluationScores).where(eq(evaluationScores.assignmentId, mine.id)),
    ).toHaveLength(0);
  });

  it('eksik ya da aralık dışı puanla gönderilemez; gönderilen değişmez', async () => {
    const { world, a, application, mine, first, second } = await scene();
    const submit = (scores: Record<string, number>, note = '') =>
      a.client.post(`${base(world)}/assignments/${mine.id}/submit`, { scores, privateNote: note });
    const current = async () => (await rowsOf(application.id)).find((row) => row.id === mine.id);

    const incomplete = await submit({ [first.id]: 7 });
    expect([incomplete.status, incomplete.body.error.code]).toEqual([400, 'VALIDATION_FAILED']);
    expect(Object.keys(incomplete.body.error.fields)).toEqual([`scores.${second.id}`]);
    expect((await submit({ [first.id]: 7, [second.id]: 11 })).status).toBe(400);
    expect((await current())?.status).toBe('pending');

    expect((await submit({ [first.id]: 7, [second.id]: 9 }, 'İyi aday')).status).toBe(204);
    expect(await current()).toMatchObject({ status: 'submitted', privateNote: 'İyi aday' });
    expect((await current())?.submittedAt).not.toBeNull();

    // Gönderildikten sonra hiçbir uçtan değiştirilemez.
    const put = await a.client.request('PUT', `${base(world)}/assignments/${mine.id}/scores`, {
      scores: { [first.id]: 1 },
      privateNote: 'değişti',
    });
    expect([put.status, put.body.error.code]).toEqual([409, 'INVALID_STATE']);
    expect((await submit({ [first.id]: 1, [second.id]: 1 })).status).toBe(409);
    expect(
      (await a.client.post(`${base(world)}/assignments/${mine.id}/recuse`, { reason: 'Vazgeçtim artık' }))
        .status,
    ).toBe(409);
    const scores = await t.db
      .select()
      .from(evaluationScores)
      .where(eq(evaluationScores.assignmentId, mine.id));
    expect(Object.fromEntries(scores.map((score) => [score.criterionId, score.score]))).toEqual({
      [first.id]: 7,
      [second.id]: 9,
    });
    const logs = await t.db.select().from(auditLogs).where(eq(auditLogs.entityId, application.id));
    const submitted = logs.filter((log) => log.action === 'evaluation.submitted');
    expect(submitted).toHaveLength(1);
    expect(JSON.stringify(submitted[0])).not.toContain('İyi aday');
  });

  it('başkasının atamasını görüntüleyemez, puanlayamaz, gönderemez, çekilemez', async () => {
    const { world, a, theirs, first } = await scene();
    const path = `${base(world)}/assignments/${theirs.id}`;
    expect((await a.client.get(path)).status).toBe(404);
    expect(
      (await a.client.request('PUT', `${path}/scores`, { scores: { [first.id]: 9 }, privateNote: '' }))
        .status,
    ).toBe(404);
    expect((await submitScores(a.client, world.event.id, theirs.id, world.set, 9)).status).toBe(404);
    expect((await a.client.post(`${path}/recuse`, { reason: 'Başkası adına çekilme' })).status).toBe(404);
    const [row] = await t.db
      .select()
      .from(evaluatorAssignments)
      .where(eq(evaluatorAssignments.id, theirs.id));
    expect(row?.status).toBe('pending');
    expect(
      await t.db.select().from(evaluationScores).where(eq(evaluationScores.assignmentId, theirs.id)),
    ).toHaveLength(0);
  });

  it('başka etkinliğin ataması, kendi etkinliğinin adresiyle de bulunamadı döner', async () => {
    const { mine, world, a } = await scene();
    const other = await setupSelection(t, { organizers: 1 });
    const outsider = other.organizers[0]!;
    // Yabancı organizatör kendi etkinliğinin adresiyle bu atamayı sorar.
    expect((await outsider.client.get(`${base(other)}/assignments/${mine.id}`)).status).toBe(404);
    expect(
      (
        await outsider.client.request('PUT', `${base(other)}/assignments/${mine.id}/scores`, {
          scores: {},
          privateNote: '',
        })
      ).status,
    ).toBe(404);
    // Atamanın sahibi bile başka etkinliğin adresiyle erişemez (orada yetkisi yok).
    expect((await a.client.get(`/api/events/${other.event.id}/assignments/${mine.id}`)).status).toBe(403);
    expect((await a.client.get(`${base(world)}/assignments/${mine.id}`)).status).toBe(200);
  });

  it('değerlendirmeden çıkan başvuru artık puanlanamaz', async () => {
    const { world, a, application, mine, first, second } = await scene();
    await t.db.update(applications).set({ status: 'withdrawn' }).where(eq(applications.id, application.id));
    const response = await a.client.post(`${base(world)}/assignments/${mine.id}/submit`, {
      scores: { [first.id]: 5, [second.id]: 5 },
      privateNote: '',
    });
    expect([response.status, response.body.error.code]).toEqual([409, 'INVALID_STATE']);
  });

  it('atama ekranı başvuru özetini verir; iletişim bilgisi, öğrenci no ve transkript yok', async () => {
    const world = await setupSelection(t, { organizers: 1, required: 1 });
    const application = await createApplication(t, world.event.id, {
      fullName: 'Ayşe Aday',
      portfolioUrl: 'https://ornek.test/portfolyo',
      email: 'gizli.eposta@ogrenci.test',
    });
    const [{ client, id }] = world.organizers as [Organizer];
    await client.post(`${base(world)}/assignments/auto`);
    const assignment = (await assignmentOf(t, application.id, id))!;
    const response = await client.get(`${base(world)}/assignments/${assignment.id}`);
    expect(response.status).toBe(200);
    expect(response.body.application).toMatchObject({
      number: application.number,
      fullName: 'Ayşe Aday',
      category: 'programmer',
      classYear: 1,
      gpa: 3,
      department: 'Bilgisayar Mühendisliği',
      technologies: ['C#', 'Unity'],
      portfolioUrl: 'https://ornek.test/portfolyo',
    });
    expect(response.body.application.faculty).toContain('Fakülte');
    expect(response.body.github).toMatchObject({ state: 'none', summary: null, profileUrl: null });
    const text = JSON.stringify(response.body);
    for (const secret of [application.studentNo, 'gizli.eposta', '5550000000', 'transcript', 'transkript']) {
      expect(text, secret).not.toContain(secret);
    }
  });

  it('https olmayan portfolyo bağlantısı ekrana verilmez', async () => {
    const world = await setupSelection(t, { organizers: 1, required: 1 });
    const application = await createApplication(t, world.event.id, { portfolioUrl: 'javascript:alert(1)' });
    const [{ client, id }] = world.organizers as [Organizer];
    await client.post(`${base(world)}/assignments/auto`);
    const assignment = (await assignmentOf(t, application.id, id))!;
    const response = await client.get(`${base(world)}/assignments/${assignment.id}`);
    expect(response.body.application.portfolioUrl).toBeNull();
  });
});

describe('bağımsızlık: kendi puanını göndermeden başkasınınkini görememe', () => {
  it('gönderene kadar hiçbir uçtan öteki değerlendiricinin puanı ve notu görünmez', async () => {
    const world = await setupSelection(t, { organizers: 3, required: 2 });
    const application = await createApplication(t, world.event.id);
    const [x, y, z] = world.organizers as [Organizer, Organizer, Organizer];
    await x.client.post(`${base(world)}/assignments`, { applicationId: application.id, evaluatorId: x.id });
    await x.client.post(`${base(world)}/assignments`, { applicationId: application.id, evaluatorId: y.id });
    const xs = (await assignmentOf(t, application.id, x.id))!;
    const ys = (await assignmentOf(t, application.id, y.id))!;
    const evaluations = `${base(world)}/applications/${application.id}/evaluations`;

    // y gönderir; x henüz göndermedi.
    expect((await submitScores(y.client, world.event.id, ys.id, world.set, 9, 'GIZLI-NOT-Y')).status).toBe(
      204,
    );
    await x.client.request('PUT', `${base(world)}/assignments/${xs.id}/scores`, {
      scores: { [world.set.criteria[0]!.id]: 3 },
      privateNote: 'GIZLI-TASLAK-X',
    });

    const blocked = await x.client.get(evaluations);
    expect([blocked.status, blocked.body.error.code]).toEqual([403, 'FORBIDDEN']);
    // x'in öteki ekranları da y'den hiçbir iz taşımaz.
    const seen = JSON.stringify([
      (await x.client.get(`${base(world)}/assignments/${xs.id}`)).body,
      (await x.client.get(`${base(world)}/assignments/mine`)).body,
      (await x.client.get(`${base(world)}/selection/overview`)).body,
    ]);
    expect(seen).not.toContain('GIZLI-NOT-Y');
    // Ataması olmayan organizatör de göremez.
    expect((await z.client.get(evaluations)).status).toBe(403);
    // y gönderdi ama x'in taslağı yine de y'ye görünmez.
    const forY = await y.client.get(evaluations);
    expect(forY.status).toBe(200);
    expect(JSON.stringify(forY.body)).not.toContain('GIZLI-TASLAK-X');
    expect(forY.body.criteriaSets[0].evaluations).toHaveLength(1);

    // x kendi puanını gönderince y'ninkini ve özel notunu görür.
    expect((await submitScores(x.client, world.event.id, xs.id, world.set, 6, 'NOT-X')).status).toBe(204);
    const open = await x.client.get(evaluations);
    expect(open.status).toBe(200);
    const [set] = open.body.criteriaSets;
    expect(set.evaluations).toHaveLength(2);
    const theirs = set.evaluations.find((entry: { mine: boolean }) => !entry.mine);
    expect(theirs).toMatchObject({ privateNote: 'GIZLI-NOT-Y', evaluatorName: expect.any(String) });
    expect(Object.values(theirs.scores)).toEqual([9, 9]);
    // Atanmamış z hâlâ göremez.
    expect((await z.client.get(evaluations)).status).toBe(403);
  });

  it('yönetici bile atanmadıkça başkasının puanını göremez; başka etkinliğin başvurusu bulunamadı döner', async () => {
    const world = await setupSelection(t, { organizers: 1, required: 1 });
    const other = await setupSelection(t, { organizers: 1, required: 1 });
    const application = await createApplication(t, world.event.id);
    const foreign = await createApplication(t, other.event.id);
    const admin = await t.signIn(await t.createUser({ isAdmin: true }));
    expect((await admin.get(`${base(world)}/applications/${application.id}/evaluations`)).status).toBe(403);
    const response = await world.organizers[0]!.client.get(
      `${base(world)}/applications/${foreign.id}/evaluations`,
    );
    expect(response.status).toBe(404);
  });

  it('özel not hiçbir özet ekranında görünmez', async () => {
    const world = await setupSelection(t, { organizers: 1, required: 1 });
    const application = await createApplication(t, world.event.id);
    const [{ client, id }] = world.organizers as [Organizer];
    await client.post(`${base(world)}/assignments/auto`);
    const assignment = (await assignmentOf(t, application.id, id))!;
    await submitScores(client, world.event.id, assignment.id, world.set, 5, 'ÖZEL-NOT-SIZMAMALI');
    const lists = JSON.stringify([
      (await client.get(`${base(world)}/selection/overview`)).body,
      (await client.get(`${base(world)}/criteria-sets`)).body,
      (await client.get(`${base(world)}/assignments/mine`)).body,
    ]);
    expect(lists).not.toContain('ÖZEL-NOT-SIZMAMALI');
  });
});

describe('"Bu kişiyi tanıyorum": çekilme', () => {
  it('gerekçe zorunlu; çekilince yerine başka organizatör atanır, çekilen bir daha atanmaz', async () => {
    const world = await setupSelection(t, { organizers: 3, required: 2 });
    const application = await createApplication(t, world.event.id);
    const [{ client }] = world.organizers as [Organizer];
    await client.post(`${base(world)}/assignments/auto`);
    const first = (await rowsOf(application.id))[0]!;
    const recuser = world.organizers.find((organizer) => organizer.id === first.evaluatorId)!;
    const path = `${base(world)}/assignments/${first.id}/recuse`;

    for (const reason of [undefined, '', 'kısa']) {
      const response = await recuser.client.post(path, reason === undefined ? {} : { reason });
      expect([response.status, response.body.error.code], String(reason)).toEqual([400, 'VALIDATION_FAILED']);
    }
    await recuser.client.request('PUT', `${base(world)}/assignments/${first.id}/scores`, {
      scores: { [world.set.criteria[0]!.id]: 4 },
      privateNote: 'taslak',
    });

    const response = await recuser.client.post(path, { reason: 'Aday sınıf arkadaşım' });
    expect([response.status, response.body]).toEqual([200, { replaced: true, needsReviewer: false }]);
    const rows = await rowsOf(application.id);
    expect(rows).toHaveLength(3);
    expect(rows.find((row) => row.id === first.id)).toMatchObject({
      status: 'recused',
      recusedReason: 'Aday sınıf arkadaşım',
      privateNote: '',
    });
    expect(
      await t.db.select().from(evaluationScores).where(eq(evaluationScores.assignmentId, first.id)),
    ).toHaveLength(0);
    expect(rows.filter((row) => row.status === 'pending')).toHaveLength(2);

    // Yeniden atama yolları kapalı.
    expect((await client.post(`${base(world)}/assignments/auto`)).body.assigned).toBe(0);
    const manual = await client.post(`${base(world)}/assignments`, {
      applicationId: application.id,
      evaluatorId: recuser.id,
    });
    expect(manual.status).toBe(409);
    // Aynı çekilme ikinci kez yapılamaz.
    expect((await recuser.client.post(path, { reason: 'Aday sınıf arkadaşım' })).status).toBe(409);
    const logs = await t.db.select().from(auditLogs).where(eq(auditLogs.action, 'assignment.recused'));
    expect(logs.find((log) => log.entityId === application.id)?.reason).toBe('Aday sınıf arkadaşım');
  });

  it('yerine atanacak kimse yoksa çekilme yine olur, başvuru atama bekler', async () => {
    const world = await setupSelection(t, { organizers: 2, required: 2 });
    const application = await createApplication(t, world.event.id);
    await world.organizers[0]!.client.post(`${base(world)}/assignments/auto`);
    const mine = (await assignmentOf(t, application.id, world.organizers[0]!.id))!;
    const response = await world.organizers[0]!.client.post(`${base(world)}/assignments/${mine.id}/recuse`, {
      reason: 'Aday akrabam',
    });
    // Yer gerçekten boş kaldı: ekran "elle atama yap" önerebilir.
    expect(response.body).toEqual({ replaced: false, needsReviewer: true });
    const overview = await world.organizers[1]!.client.get(`${base(world)}/selection/overview`);
    expect(overview.body.counts).toMatchObject({ candidates: 1, awaitingAssignment: 1 });
  });

  it('başvuru artık değerlendirilmiyorsa çekilme olur ama boş yer yok: personel önerisi çıkmaz', async () => {
    const world = await setupSelection(t, { organizers: 3, required: 2 });
    const application = await createApplication(t, world.event.id);
    await world.organizers[0]!.client.post(`${base(world)}/assignments/auto`);
    const mine = (await rowsOf(application.id))[0]!;
    const recuser = world.organizers.find((organizer) => organizer.id === mine.evaluatorId)!;
    // Çekilme penceresi açıkken başvuru geri çekildi.
    await t.db.update(applications).set({ status: 'withdrawn' }).where(eq(applications.id, application.id));

    const response = await recuser.client.post(`${base(world)}/assignments/${mine.id}/recuse`, {
      reason: 'Aday arkadaşım',
    });
    expect([response.status, response.body]).toEqual([200, { replaced: false, needsReviewer: false }]);
  });
});

describe('puan gövdesi doğrulaması', () => {
  async function single() {
    const world = await setupSelection(t, { organizers: 1, required: 1 });
    const application = await createApplication(t, world.event.id, { status: 'verified' });
    const [{ client, id }] = world.organizers as [Organizer];
    await client.post(`${base(world)}/assignments/auto`);
    const assignment = (await assignmentOf(t, application.id, id))!;
    return { world, client, assignment };
  }

  it('büyük harfle yazılmış ölçüt kimliği küçük harfe çevrilir: taslak ve gönderim çalışır', async () => {
    const { world, client, assignment } = await single();
    const [first, second] = world.set.criteria as [
      (typeof world.set.criteria)[number],
      (typeof world.set.criteria)[number],
    ];
    const save = await client.request('PUT', `${base(world)}/assignments/${assignment.id}/scores`, {
      scores: { [first.id.toUpperCase()]: 7 },
      privateNote: '',
    });
    expect(save.status).toBe(204);
    const saved = await t.db
      .select()
      .from(evaluationScores)
      .where(eq(evaluationScores.assignmentId, assignment.id));
    expect(saved.map((row) => [row.criterionId, row.score])).toEqual([[first.id, 7]]);

    const submit = await client.post(`${base(world)}/assignments/${assignment.id}/submit`, {
      scores: { [first.id.toUpperCase()]: 7, [second.id.toUpperCase()]: 8 },
      privateNote: '',
    });
    expect(submit.status).toBe(204);
  });

  it('küçültünce aynı kimliğe düşen iki anahtar reddedilir', async () => {
    const { world, client, assignment } = await single();
    const first = world.set.criteria[0]!;
    const response = await client.request('PUT', `${base(world)}/assignments/${assignment.id}/scores`, {
      scores: { [first.id.toUpperCase()]: 7, [first.id]: 8 },
      privateNote: '',
    });
    expect([response.status, response.body.error.code]).toEqual([400, 'VALIDATION_FAILED']);
    expect(
      await t.db.select().from(evaluationScores).where(eq(evaluationScores.assignmentId, assignment.id)),
    ).toHaveLength(0);
  });

  it('notta ve çekilme gerekçesinde NUL karakteri 500 değil, alan hatası verir', async () => {
    const { world, client, assignment } = await single();
    const note = await client.request('PUT', `${base(world)}/assignments/${assignment.id}/scores`, {
      scores: {},
      privateNote: 'ab\u0000cd',
    });
    expect([note.status, note.body.error.code]).toEqual([400, 'VALIDATION_FAILED']);
    expect(Object.keys(note.body.error.fields)[0]).toContain('privateNote');
    const reason = await client.post(`${base(world)}/assignments/${assignment.id}/recuse`, {
      reason: 'tanıyorum\u0000kendisini',
    });
    expect([reason.status, reason.body.error.code]).toEqual([400, 'VALIDATION_FAILED']);
    const [row] = await t.db
      .select()
      .from(evaluatorAssignments)
      .where(eq(evaluatorAssignments.id, assignment.id));
    expect(row?.status).toBe('pending');
  });
});

describe('erişimi kalkan değerlendirici', () => {
  const revoke = (world: SelectionWorld, userId: string) =>
    t.db.delete(eventRoles).where(and(eq(eventRoles.eventId, world.event.id), eq(eventRoles.userId, userId)));

  it('bekleyen ataması yer tutmaz: otomatik atama o yeri başka organizatöre verir', async () => {
    const world = await setupSelection(t, { organizers: 3, required: 2 });
    const [a, b, c] = world.organizers as [Organizer, Organizer, Organizer];
    const application = await createApplication(t, world.event.id, { status: 'verified' });
    for (const person of [a, b]) {
      await a.client.post(`${base(world)}/assignments`, {
        applicationId: application.id,
        evaluatorId: person.id,
      });
    }
    await revoke(world, b.id);

    // Genel bakış başvuruyu yeniden atama bekler gösterir; b'nin satırı yer tutmuyor.
    const overview = await a.client.get(`${base(world)}/selection/overview`);
    expect(overview.body.counts.awaitingAssignment).toBe(1);
    expect(overview.body.awaiting[0]).toMatchObject({ applicationId: application.id, assigned: 1 });

    const response = await a.client.post(`${base(world)}/assignments/auto`);
    expect(response.body).toEqual({ assigned: 1, applications: 1, unfilled: 0 });
    const rows = await rowsOf(application.id);
    expect(rows.map((row) => row.evaluatorId).sort()).toEqual([a.id, b.id, c.id].sort());
    // Yerine c atandığı için b'nin bekleyen ataması emekliye ayrıldı.
    expect(rows.find((row) => row.evaluatorId === b.id)).toMatchObject({ status: 'recused' });
    expect((await a.client.get(`${base(world)}/selection/overview`)).body.counts.awaitingAssignment).toBe(0);
  });

  it('elle atama da o yeri doldurabilir', async () => {
    const world = await setupSelection(t, { organizers: 3, required: 2 });
    const [a, b, c] = world.organizers as [Organizer, Organizer, Organizer];
    const application = await createApplication(t, world.event.id, { status: 'verified' });
    for (const person of [a, b]) {
      await a.client.post(`${base(world)}/assignments`, {
        applicationId: application.id,
        evaluatorId: person.id,
      });
    }
    await revoke(world, b.id);
    const assigned = await a.client.post(`${base(world)}/assignments`, {
      applicationId: application.id,
      evaluatorId: c.id,
    });
    expect(assigned.status).toBe(201);
    // Şimdi iki yer de dolu; üçüncü atama reddedilir.
    const fourth = await t.createUser();
    await t.grant(fourth.id, world.event.id, 'organizer');
    const extra = await a.client.post(`${base(world)}/assignments`, {
      applicationId: application.id,
      evaluatorId: fourth.id,
    });
    expect([extra.status, extra.body.error.code]).toEqual([409, 'INVALID_STATE']);
  });

  it('gönderilmiş puan korunur ve yer tutmaya devam eder', async () => {
    const world = await setupSelection(t, { organizers: 2, required: 1 });
    const [a, b] = world.organizers as [Organizer, Organizer];
    const application = await createApplication(t, world.event.id, { status: 'verified' });
    await a.client.post(`${base(world)}/assignments`, { applicationId: application.id, evaluatorId: b.id });
    const mine = (await assignmentOf(t, application.id, b.id))!;
    expect((await submitScores(b.client, world.event.id, mine.id, world.set, 8)).status).toBe(204);
    await revoke(world, b.id);

    expect((await a.client.post(`${base(world)}/assignments/auto`)).body.assigned).toBe(0);
    expect((await a.client.get(`${base(world)}/selection/overview`)).body.counts).toMatchObject({
      awaitingAssignment: 0,
      complete: 1,
    });
    const rows = await rowsOf(application.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ evaluatorId: b.id, status: 'submitted' });
    expect(
      await t.db.select().from(evaluationScores).where(eq(evaluationScores.assignmentId, mine.id)),
    ).toHaveLength(world.set.criteria.length);
  });
});

describe('yerine atanan değerlendiricinin eski ataması emekli olur', () => {
  const revoke = (world: SelectionWorld, userId: string) =>
    t.db.delete(eventRoles).where(and(eq(eventRoles.eventId, world.event.id), eq(eventRoles.userId, userId)));

  /** a ve b atanmış; b bir taslak puan kaydetmiş. b'nin rolü alınır. */
  async function scene() {
    const world = await setupSelection(t, { organizers: 3, required: 2 });
    const [a, b, c] = world.organizers as [Organizer, Organizer, Organizer];
    const application = await createApplication(t, world.event.id, { status: 'verified' });
    for (const person of [a, b]) {
      await a.client.post(`${base(world)}/assignments`, {
        applicationId: application.id,
        evaluatorId: person.id,
      });
    }
    const mine = (await assignmentOf(t, application.id, b.id))!;
    const draft = await b.client.request('PUT', `${base(world)}/assignments/${mine.id}/scores`, {
      scores: { [world.set.criteria[0]!.id]: 4 },
      privateNote: 'taslak',
    });
    expect(draft.status).toBe(204);
    await revoke(world, b.id);
    return { world, a, b, c, application, mine };
  }

  it('otomatik atama yerine birini koyunca eski atama emekli olur; rol geri verilse de puan giremez', async () => {
    const { world, a, b, c, application, mine } = await scene();
    expect((await a.client.post(`${base(world)}/assignments/auto`)).body.assigned).toBe(1);

    const [row] = await t.db.select().from(evaluatorAssignments).where(eq(evaluatorAssignments.id, mine.id));
    expect(row).toMatchObject({ status: 'recused', privateNote: '' });
    expect(row?.recusedReason).toContain('yerine başka bir değerlendirici');
    expect(
      await t.db.select().from(evaluationScores).where(eq(evaluationScores.assignmentId, mine.id)),
    ).toHaveLength(0);
    const logs = await t.db.select().from(auditLogs).where(eq(auditLogs.action, 'assignment.retired'));
    expect(logs.find((log) => log.entityId === application.id)?.details).toMatchObject({
      evaluatorId: b.id,
    });

    // Rol geri verilir: b hâlâ puan gönderemez, taslak da kaydedemez; yeniden atanamaz.
    await t.grant(b.id, world.event.id, 'organizer');
    const submit = await submitScores(b.client, world.event.id, mine.id, world.set, 9);
    expect([submit.status, submit.body.error.code]).toEqual([409, 'INVALID_STATE']);
    const save = await b.client.request('PUT', `${base(world)}/assignments/${mine.id}/scores`, {
      scores: { [world.set.criteria[0]!.id]: 4 },
      privateNote: '',
    });
    expect([save.status, save.body.error.code]).toEqual([409, 'INVALID_STATE']);
    const again = await a.client.post(`${base(world)}/assignments`, {
      applicationId: application.id,
      evaluatorId: b.id,
    });
    expect(again.status).toBe(409);
    // İki yer de dolu: a ve c.
    const open = (await rowsOf(application.id)).filter((item) => item.status !== 'recused');
    expect(open.map((item) => item.evaluatorId).sort()).toEqual([a.id, c.id].sort());
  });

  it('elle atama da eski atamayı emekli eder', async () => {
    const { world, a, b, c, application, mine } = await scene();
    const assigned = await a.client.post(`${base(world)}/assignments`, {
      applicationId: application.id,
      evaluatorId: c.id,
    });
    expect(assigned.status).toBe(201);
    const [row] = await t.db.select().from(evaluatorAssignments).where(eq(evaluatorAssignments.id, mine.id));
    expect(row?.status).toBe('recused');

    await t.grant(b.id, world.event.id, 'organizer');
    expect((await submitScores(b.client, world.event.id, mine.id, world.set, 9)).status).toBe(409);
  });

  it('yerine kimse atanamadıysa bekleyen atama kalır: rolü dönen kişi puanını verebilir', async () => {
    const world = await setupSelection(t, { organizers: 2, required: 2 });
    const [a, b] = world.organizers as [Organizer, Organizer];
    const application = await createApplication(t, world.event.id, { status: 'verified' });
    await a.client.post(`${base(world)}/assignments/auto`);
    const mine = (await assignmentOf(t, application.id, b.id))!;
    await revoke(world, b.id);

    expect((await a.client.post(`${base(world)}/assignments/auto`)).body).toEqual({
      assigned: 0,
      applications: 0,
      unfilled: 1,
    });
    const [row] = await t.db.select().from(evaluatorAssignments).where(eq(evaluatorAssignments.id, mine.id));
    expect(row?.status).toBe('pending');

    await t.grant(b.id, world.event.id, 'organizer');
    expect((await submitScores(b.client, world.event.id, mine.id, world.set, 9)).status).toBe(204);
  });

  it('gönderilmiş puanlara dokunulmaz: yalnızca bekleyen atama emekli olur', async () => {
    const world = await setupSelection(t, { organizers: 3, required: 2 });
    const [a, b, c] = world.organizers as [Organizer, Organizer, Organizer];
    const application = await createApplication(t, world.event.id, { status: 'verified' });
    for (const person of [a, b]) {
      await c.client.post(`${base(world)}/assignments`, {
        applicationId: application.id,
        evaluatorId: person.id,
      });
    }
    const done = (await assignmentOf(t, application.id, b.id))!;
    expect((await submitScores(b.client, world.event.id, done.id, world.set, 8)).status).toBe(204);
    await revoke(world, a.id);

    expect((await c.client.post(`${base(world)}/assignments/auto`)).body.assigned).toBe(1);
    const rows = await rowsOf(application.id);
    expect(rows.find((row) => row.evaluatorId === a.id)?.status).toBe('recused');
    expect(rows.find((row) => row.evaluatorId === b.id)?.status).toBe('submitted');
    expect(
      await t.db.select().from(evaluationScores).where(eq(evaluationScores.assignmentId, done.id)),
    ).toHaveLength(world.set.criteria.length);
  });
});

describe('çekilme ve ölçüt etkinleştirme sıraya girer', () => {
  /** Üç organizatör, iki yer; ikisine atanmış bir başvuru ve çekilecek kişi. */
  async function scene() {
    const world = await setupSelection(t, { organizers: 3, required: 2 });
    const application = await createApplication(t, world.event.id, { status: 'verified' });
    await world.organizers[0]!.client.post(`${base(world)}/assignments/auto`);
    const old = (await rowsOf(application.id))[0]!;
    const recuser = world.organizers.find((organizer) => organizer.id === old.evaluatorId)!;
    const next = (await recuser.client.post(`${base(world)}/criteria-sets`)).body.id as string;
    return { world, application, old, recuser, next };
  }

  it('eski atamaya gelen çekilme, güncel sürümdeki atamaya uygulanır', async () => {
    const { world, application, old, recuser, next } = await scene();
    expect((await activateSet(recuser.client, world.event.id, next)).body.carriedOver).toBe(2);

    // Sayfa eski sürümdeyken açılmıştı: istek eski atamanın kimliğiyle gelir.
    const response = await recuser.client.post(`${base(world)}/assignments/${old.id}/recuse`, {
      reason: 'Aday arkadaşım',
    });
    expect([response.status, response.body]).toEqual([200, { replaced: true, needsReviewer: false }]);

    const rows = await rowsOf(application.id);
    const current = rows.filter((row) => row.criteriaSetId === next);
    expect(current.find((row) => row.evaluatorId === recuser.id)).toMatchObject({
      status: 'recused',
      recusedReason: 'Aday arkadaşım',
    });
    // Yerine üçüncü organizatör geldi: güncel sürümde iki yer dolu, çekilen kişi tutmuyor.
    expect(current.filter((row) => row.status === 'pending')).toHaveLength(2);
    expect(current.some((row) => row.status === 'pending' && row.evaluatorId === recuser.id)).toBe(false);
  });

  it('güncel sürümde atama yoksa eski atamaya gelen çekilme reddedilir', async () => {
    const { world, application, old, recuser, next } = await scene();
    // Başvuru geri çekilince yeni sürüme taşınmaz.
    await t.db.update(applications).set({ status: 'withdrawn' }).where(eq(applications.id, application.id));
    await activateSet(recuser.client, world.event.id, next);

    const response = await recuser.client.post(`${base(world)}/assignments/${old.id}/recuse`, {
      reason: 'Aday arkadaşım',
    });
    expect([response.status, response.body.error.code]).toEqual([409, 'INVALID_STATE']);
    expect((await rowsOf(application.id)).filter((row) => row.status === 'recused')).toHaveLength(0);
  });

  it('etkinlik kilidi tutulurken gelen çekilme ve etkinleştirme sırayla çalışır; çekilen kişi yeni sürümde atanmış kalmaz', async () => {
    const { world, application, old, recuser, next } = await scene();
    let calls: Promise<[{ status: number; body: unknown }, { status: number; body: unknown }]> | undefined;
    // Etkinleştirme için ekrandaki sürüm bilgisi kilit alınmadan önce okunur.
    const seen = (await recuser.client.get(`${base(world)}/criteria-sets`)).body.find(
      (set: { id: string }) => set.id === next,
    ).revision as string;
    await t.db.transaction(async (tx) => {
      await tx.select().from(events).where(eq(events.id, world.event.id)).for('no key update');
      calls = Promise.all([
        recuser.client.post(`${base(world)}/assignments/${old.id}/recuse`, { reason: 'Aday arkadaşım' }),
        activateSet(recuser.client, world.event.id, next, seen),
      ]);
      await waitForBlockedQueries(t.db, 2);
    });
    const [recusal, activation] = await calls!;
    expect([recusal.status, activation.status]).toEqual([200, 200]);

    // Hangisi önce çalışırsa çalışsın: çekilen kişi yeni sürümde bekleyen atama olarak kalmaz.
    const rows = await rowsOf(application.id);
    const inNext = rows.filter((row) => row.criteriaSetId === next && row.evaluatorId === recuser.id);
    expect(inNext.every((row) => row.status === 'recused')).toBe(true);
    expect(rows.filter((row) => row.criteriaSetId === next && row.status === 'pending')).toHaveLength(2);
  });
});

describe('genel bakış ve listeler', () => {
  it('atanmayı bekleyen ve değerlendirmesi eksik başvuruları, organizatör bazında sayar', async () => {
    const world = await setupSelection(t, { organizers: 2, required: 2 });
    const [a, b] = world.organizers as [Organizer, Organizer];
    const done = await createApplication(t, world.event.id);
    const waiting = await createApplication(t, world.event.id, { status: 'verified' });
    const halfway = await createApplication(t, world.event.id);
    await a.client.post(`${base(world)}/assignments`, { applicationId: done.id, evaluatorId: a.id });
    await a.client.post(`${base(world)}/assignments`, { applicationId: done.id, evaluatorId: b.id });
    await a.client.post(`${base(world)}/assignments`, { applicationId: halfway.id, evaluatorId: a.id });
    await a.client.post(`${base(world)}/assignments`, { applicationId: halfway.id, evaluatorId: b.id });
    for (const organizer of [a, b]) {
      const assignment = (await assignmentOf(t, done.id, organizer.id))!;
      await submitScores(organizer.client, world.event.id, assignment.id, world.set, 6);
    }
    await submitScores(a.client, world.event.id, (await assignmentOf(t, halfway.id, a.id))!.id, world.set, 6);

    const { body } = await a.client.get(`${base(world)}/selection/overview`);
    expect(body.stageEnded).toBe(true);
    expect(body.criteriaSet).toMatchObject({ version: 1 });
    expect(body.counts).toEqual({ candidates: 3, awaitingAssignment: 1, evaluating: 1, complete: 1 });
    expect(body.awaiting.map((row: { applicationId: string }) => row.applicationId)).toEqual([waiting.id]);
    // Puanı eksik kalan başvuru, kimin bekleniyor olduğuyla birlikte ayrıca görünür.
    expect(body.scoring).toEqual([
      {
        applicationId: halfway.id,
        number: halfway.number,
        fullName: 'Aday Kişi',
        category: 'programmer',
        assigned: 2,
        submitted: 1,
        waitingOn: ['Test Kişisi'],
      },
    ]);
    const byId = Object.fromEntries(
      body.evaluators.map((row: { id: string; pending: number; submitted: number }) => [row.id, row]),
    );
    expect(byId[a.id]).toMatchObject({ pending: 0, submitted: 2, recused: 0 });
    expect(byId[b.id]).toMatchObject({ pending: 1, submitted: 1, recused: 0 });
  });

  it('"bana atananlar" yalnızca kendi atamalarını, duruma göre süzülmüş verir', async () => {
    const world = await setupSelection(t, { organizers: 2, required: 1 });
    const [a, b] = world.organizers as [Organizer, Organizer];
    const [one, two] = [
      await createApplication(t, world.event.id),
      await createApplication(t, world.event.id),
    ];
    await a.client.post(`${base(world)}/assignments`, { applicationId: one.id, evaluatorId: a.id });
    await a.client.post(`${base(world)}/assignments`, { applicationId: two.id, evaluatorId: b.id });
    await submitScores(a.client, world.event.id, (await assignmentOf(t, one.id, a.id))!.id, world.set, 5);

    const all = await a.client.get(`${base(world)}/assignments/mine`);
    expect(all.body.items.map((item: { applicationNumber: number }) => item.applicationNumber)).toEqual([
      one.number,
    ]);
    expect((await a.client.get(`${base(world)}/assignments/mine?status=pending`)).body.items).toHaveLength(0);
    expect((await a.client.get(`${base(world)}/assignments/mine?status=submitted`)).body.items).toHaveLength(
      1,
    );
    expect((await a.client.get(`${base(world)}/assignments/mine?status=bozuk`)).status).toBe(400);
    expect(
      (await b.client.get(`${base(world)}/assignments/mine?status=pending`)).body.items.map(
        (item: { applicationNumber: number }) => item.applicationNumber,
      ),
    ).toEqual([two.number]);
  });
});

describe('yetki', () => {
  it('eğitmen, yardımcı, jüri ve katılımcı hiçbir seçim ucuna giremez', async () => {
    const world = await setupSelection(t, { organizers: 1, required: 1 });
    const application = await createApplication(t, world.event.id);
    await world.organizers[0]!.client.post(`${base(world)}/assignments/auto`);
    const assignment = (await assignmentOf(t, application.id, world.organizers[0]!.id))!;
    const probes: [string, string, unknown?][] = [
      ['GET', `${base(world)}/selection/overview`],
      ['POST', `${base(world)}/assignments/auto`],
      ['GET', `${base(world)}/assignments/mine`],
      ['GET', `${base(world)}/assignments/${assignment.id}`],
      ['PUT', `${base(world)}/assignments/${assignment.id}/scores`, { scores: {}, privateNote: '' }],
      ['POST', `${base(world)}/assignments/${assignment.id}/submit`, { scores: {}, privateNote: '' }],
      ['GET', `${base(world)}/applications/${application.id}/evaluations`],
      ['POST', `${base(world)}/selection-lists`, {}],
      ['GET', `${base(world)}/selection-lists`],
    ];
    for (const role of ['instructor', 'assistant', 'jury', 'participant'] as const) {
      const user = await t.createUser();
      await t.grant(user.id, world.event.id, role);
      const client = await t.signIn(user);
      for (const [method, path, body] of probes) {
        const response = await client.request(method, path, body);
        expect(response.status, `${role} ${method} ${path}`).toBe(403);
      }
    }
    const [row] = await t.db
      .select()
      .from(evaluatorAssignments)
      .where(eq(evaluatorAssignments.id, assignment.id));
    expect(row?.status).toBe('pending');
    // Hiçbir istek yeni atama ya da puan bırakmadı.
    expect(
      await t.db
        .select()
        .from(evaluatorAssignments)
        .where(and(eq(evaluatorAssignments.eventId, world.event.id))),
    ).toHaveLength(1);
  });
});
