import { and, eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  applications,
  auditLogs,
  criteria,
  criteriaSets,
  evaluationScores,
  evaluatorAssignments,
  events,
} from '../src/db/schema/index.js';
import { createTestApp, type TestApp } from './support/app.js';
import {
  activateSet,
  assignmentOf,
  createApplication,
  createCriteriaSet,
  setApplicationStage,
  setupSelection,
  submitScores,
} from './support/selection-fixtures.js';

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());

const ok = (name: string, weight: number) => ({ name, description: '', minScore: 0, maxScore: 10, weight });

/** Ölçütsüz etkinlik ve bir organizatör. */
async function bareEvent() {
  const event = await t.createEvent();
  const user = await t.createUser();
  await t.grant(user.id, event.id, 'organizer');
  return { event, client: await t.signIn(user), user };
}

async function draftSet(client: Awaited<ReturnType<typeof bareEvent>>['client'], eventId: string) {
  const created = await client.post(`/api/events/${eventId}/criteria-sets`, { copyFromActive: false });
  expect(created.status).toBe(201);
  return created.body.id as string;
}

describe('kabul testi 15: ölçütler sürümlü, ağırlık toplamı 100, kilitli küme değişmez', () => {
  it('ağırlık toplamı 100 değilse etkinleştirme reddedilir; alan hatası döner', async () => {
    const { event, client } = await bareEvent();
    const setId = await draftSet(client, event.id);
    const save = await client.request('PUT', `/api/events/${event.id}/criteria-sets/${setId}/criteria`, {
      criteria: [ok('Teknik', 60), ok('Motivasyon', 30)],
    });
    expect(save.status).toBe(200);
    expect(save.body.revision).toMatch(/^[0-9a-f]{32}$/);

    const response = await activateSet(client, event.id, setId);
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_FAILED');
    expect(response.body.error.fields.weight[0]).toContain('100');
    expect(response.body.error.fields.weight[0]).toContain('90');
    const [row] = await t.db.select().from(criteriaSets).where(eq(criteriaSets.id, setId));
    expect(row?.status).toBe('draft');
  });

  it('boş küme etkinleştirilemez; 100’ü aşan toplam da reddedilir', async () => {
    const { event, client } = await bareEvent();
    const setId = await draftSet(client, event.id);
    expect((await activateSet(client, event.id, setId)).status).toBe(400);
    await client.request('PUT', `/api/events/${event.id}/criteria-sets/${setId}/criteria`, {
      criteria: [ok('Ölçüt A', 70), ok('Ölçüt B', 50)],
    });
    expect((await activateSet(client, event.id, setId)).status).toBe(400);
  });

  it('aralık dışı ağırlık, ters puan aralığı ve aynı adlı ölçüt kaydedilmez', async () => {
    const { event, client } = await bareEvent();
    const setId = await draftSet(client, event.id);
    const put = (list: unknown[]) =>
      client.request('PUT', `/api/events/${event.id}/criteria-sets/${setId}/criteria`, { criteria: list });

    for (const weight of [0, 101, -5, 12.5]) {
      const response = await put([ok('Ölçüt A', weight)]);
      expect([response.status, response.body.error.code], String(weight)).toEqual([400, 'VALIDATION_FAILED']);
      expect(Object.keys(response.body.error.fields)[0]).toContain('weight');
    }
    const reversed = await put([{ ...ok('Ölçüt A', 100), minScore: 5, maxScore: 5 }]);
    expect(reversed.status).toBe(400);
    expect((await put([ok('Aynı ad', 50), ok('aynı AD', 50)])).status).toBe(400);
    expect((await put([])).status).toBe(400);
    expect(await t.db.select().from(criteria).where(eq(criteria.setId, setId))).toHaveLength(0);
  });

  it('etkinleştirme önceki aktif kümeyi eski sürüme çevirir; hep tek aktif küme kalır', async () => {
    const { event, client } = await bareEvent();
    const first = await draftSet(client, event.id);
    await client.request('PUT', `/api/events/${event.id}/criteria-sets/${first}/criteria`, {
      criteria: [ok('Ölçüt A', 100)],
    });
    expect((await activateSet(client, event.id, first)).status).toBe(200);

    const second = (await client.post(`/api/events/${event.id}/criteria-sets`, { copyFromActive: true }))
      .body;
    expect(second.version).toBe(2);
    const copied = await t.db.select().from(criteria).where(eq(criteria.setId, second.id));
    expect(copied.map((row) => [row.name, row.weight])).toEqual([['Ölçüt A', 100]]);
    await client.request('PUT', `/api/events/${event.id}/criteria-sets/${second.id}/criteria`, {
      criteria: [ok('Ölçüt A', 50), ok('Ölçüt B', 50)],
    });
    expect((await activateSet(client, event.id, second.id)).status).toBe(200);

    const list = await client.get(`/api/events/${event.id}/criteria-sets`);
    expect(list.body.map((set: { version: number; status: string }) => [set.version, set.status])).toEqual([
      [2, 'active'],
      [1, 'retired'],
    ]);
    expect(list.body[0].weightTotal).toBe(100);
    expect(list.body[0].criteria.map((criterion: { name: string }) => criterion.name)).toEqual([
      'Ölçüt A',
      'Ölçüt B',
    ]);
  });

  it('aynı anda tek taslak olur', async () => {
    const { event, client } = await bareEvent();
    await draftSet(client, event.id);
    const again = await client.post(`/api/events/${event.id}/criteria-sets`, { copyFromActive: false });
    expect([again.status, again.body.error.code]).toEqual([409, 'CONFLICT']);
  });

  it('etkin, eski ve kilitli kümenin ölçütleri değiştirilemez', async () => {
    const world = await setupSelection(t, { organizers: 1 });
    const [{ client }] = world.organizers as [(typeof world.organizers)[number]];
    const edit = (setId: string) =>
      client.request('PUT', `/api/events/${world.event.id}/criteria-sets/${setId}/criteria`, {
        criteria: [ok('Yeni ölçüt', 100)],
      });

    const active = await edit(world.set.id);
    expect([active.status, active.body.error.code]).toEqual([409, 'INVALID_STATE']);

    // İlk puan gönderilince küme kilitlenir.
    const application = await createApplication(t, world.event.id);
    await client.post(`/api/events/${world.event.id}/assignments/auto`);
    const assignment = await assignmentOf(t, application.id, world.organizers[0]!.id);
    const [before] = await t.db.select().from(criteriaSets).where(eq(criteriaSets.id, world.set.id));
    expect(before?.lockedAt).toBeNull();
    expect((await submitScores(client, world.event.id, assignment!.id, world.set, 7)).status).toBe(204);
    const [locked] = await t.db.select().from(criteriaSets).where(eq(criteriaSets.id, world.set.id));
    expect(locked?.lockedAt).not.toBeNull();
    const refused = await edit(world.set.id);
    expect(refused.status).toBe(409);
    expect(refused.body.error.message).toContain('kilitli');

    // Eski sürüm de değiştirilemez.
    const next = (await client.post(`/api/events/${world.event.id}/criteria-sets`)).body.id as string;
    await activateSet(client, world.event.id, next);
    expect((await edit(world.set.id)).status).toBe(409);
    expect(await t.db.select().from(criteria).where(eq(criteria.setId, world.set.id))).toHaveLength(2);
  });

  it('taslak küme düzenlenir; değişiklik denetim kaydına yazılır', async () => {
    const { event, client, user } = await bareEvent();
    const setId = await draftSet(client, event.id);
    await client.request('PUT', `/api/events/${event.id}/criteria-sets/${setId}/criteria`, {
      criteria: [ok('Ölçüt A', 40), ok('Ölçüt B', 60)],
    });
    await client.request('PUT', `/api/events/${event.id}/criteria-sets/${setId}/criteria`, {
      criteria: [ok('Ölçüt C', 100)],
    });
    const rows = await t.db.select().from(criteria).where(eq(criteria.setId, setId));
    expect(rows.map((row) => row.name)).toEqual(['Ölçüt C']);
    await activateSet(client, event.id, setId);
    const logs = await t.db.select().from(auditLogs).where(eq(auditLogs.eventId, event.id));
    expect(logs.map((log) => log.action).sort()).toEqual([
      'criteria_set.activated',
      'criteria_set.created',
      'criteria_set.updated',
      'criteria_set.updated',
    ]);
    expect(logs.every((log) => log.actorId === user.id)).toBe(true);
  });

  it('başka etkinliğin kümesi bulunamadı döner', async () => {
    const [mine, other] = [await bareEvent(), await bareEvent()];
    const foreign = await draftSet(other.client, other.event.id);
    const edit = await mine.client.request(
      'PUT',
      `/api/events/${mine.event.id}/criteria-sets/${foreign}/criteria`,
      { criteria: [ok('Ölçüt A', 100)] },
    );
    expect(edit.status).toBe(404);
    expect((await activateSet(mine.client, mine.event.id, foreign)).status).toBe(404);
    expect((await activateSet(mine.client, mine.event.id, randomUUID(), 'x')).status).toBe(404);
    expect((await activateSet(mine.client, mine.event.id, 'bozuk', 'x')).status).toBe(400);
    const [row] = await t.db.select().from(criteriaSets).where(eq(criteriaSets.id, foreign));
    expect(row?.status).toBe('draft');
  });
});

describe('yeni sürüm etkinleşince eski puanlar sıralamaya girmez', () => {
  it('aynı değerlendiricilere yeni sürüm için bekleyen atama açılır, eski puan yerinde kalır', async () => {
    const world = await setupSelection(t, { organizers: 2 });
    const [first, second] = world.organizers as [
      (typeof world.organizers)[number],
      (typeof world.organizers)[number],
    ];
    const application = await createApplication(t, world.event.id);
    await first.client.post(`/api/events/${world.event.id}/assignments/auto`);
    const mine = await assignmentOf(t, application.id, first.id);
    await submitScores(first.client, world.event.id, mine!.id, world.set, 8);

    const next = (await first.client.post(`/api/events/${world.event.id}/criteria-sets`)).body.id as string;
    const activation = await activateSet(first.client, world.event.id, next);
    expect(activation.body.carriedOver).toBe(2);

    const rows = await t.db
      .select()
      .from(evaluatorAssignments)
      .where(eq(evaluatorAssignments.applicationId, application.id));
    expect(rows).toHaveLength(4);
    const fresh = rows.filter((row) => row.criteriaSetId === next);
    expect(fresh.map((row) => row.status)).toEqual(['pending', 'pending']);
    expect(fresh.map((row) => row.evaluatorId).sort()).toEqual([first.id, second.id].sort());
    // Eski puanlar silinmedi.
    expect(
      await t.db.select().from(evaluationScores).where(eq(evaluationScores.assignmentId, mine!.id)),
    ).toHaveLength(2);

    // Listede "yeniden puanlanmalı" görünür; eski sürümle puan göndermek artık mümkün değil.
    const list = await first.client.get(`/api/events/${world.event.id}/assignments/mine`);
    expect(list.body.criteriaSet.id).toBe(next);
    expect(list.body.items).toHaveLength(1);
    expect(list.body.items[0]).toMatchObject({ status: 'pending', rescore: true });
    const stale = await submitScores(first.client, world.event.id, mine!.id, world.set, 9);
    expect([stale.status, stale.body.error.code]).toEqual([409, 'INVALID_STATE']);
    expect(
      (await second.client.get(`/api/events/${world.event.id}/assignments/mine`)).body.items[0].rescore,
    ).toBe(false);
  });

  it('çekilmiş değerlendiriciye yeni sürümde atama açılmaz', async () => {
    const world = await setupSelection(t, { organizers: 3, required: 2 });
    const application = await createApplication(t, world.event.id);
    const [a] = world.organizers as [(typeof world.organizers)[number]];
    await a.client.post(`/api/events/${world.event.id}/assignments/auto`);
    const assigned = await t.db
      .select()
      .from(evaluatorAssignments)
      .where(eq(evaluatorAssignments.applicationId, application.id));
    const recuser = world.organizers.find((organizer) => organizer.id === assigned[0]!.evaluatorId)!;
    await recuser.client.post(`/api/events/${world.event.id}/assignments/${assigned[0]!.id}/recuse`, {
      reason: 'Aday arkadaşım',
    });
    const next = (await a.client.post(`/api/events/${world.event.id}/criteria-sets`)).body.id as string;
    await activateSet(a.client, world.event.id, next);
    const fresh = await t.db
      .select()
      .from(evaluatorAssignments)
      .where(
        and(
          eq(evaluatorAssignments.applicationId, application.id),
          eq(evaluatorAssignments.criteriaSetId, next),
        ),
      );
    expect(fresh).toHaveLength(2);
    expect(fresh.some((row) => row.evaluatorId === recuser.id)).toBe(false);
  });

  it('değerlendirmesi bitmiş başvurular dışındakiler için atama açılmaz', async () => {
    const world = await setupSelection(t, { organizers: 1, required: 1 });
    const open = await createApplication(t, world.event.id);
    const withdrawn = await createApplication(t, world.event.id);
    await world.organizers[0]!.client.post(`/api/events/${world.event.id}/assignments/auto`);
    await t.db.update(applications).set({ status: 'withdrawn' }).where(eq(applications.id, withdrawn.id));
    const next = (await world.organizers[0]!.client.post(`/api/events/${world.event.id}/criteria-sets`)).body
      .id as string;
    const activation = await activateSet(world.organizers[0]!.client, world.event.id, next);
    expect(activation.body.carriedOver).toBe(1);
    const rows = await t.db
      .select()
      .from(evaluatorAssignments)
      .where(eq(evaluatorAssignments.criteriaSetId, next));
    expect(rows.map((row) => row.applicationId)).toEqual([open.id]);
  });
});

describe('yetki', () => {
  it('eğitmen, yardımcı, jüri ve katılımcı ölçütlere erişemez', async () => {
    const world = await setupSelection(t, { organizers: 1 });
    for (const role of ['instructor', 'assistant', 'jury', 'participant'] as const) {
      const user = await t.createUser();
      await t.grant(user.id, world.event.id, role);
      const client = await t.signIn(user);
      expect((await client.get(`/api/events/${world.event.id}/criteria-sets`)).status, role).toBe(403);
      expect((await client.post(`/api/events/${world.event.id}/criteria-sets`)).status, role).toBe(403);
      expect((await activateSet(client, world.event.id, world.set.id)).status, role).toBe(403);
    }
  });

  it('arşivlenen etkinlikte ölçüt değiştirilemez ama okunur', async () => {
    const world = await setupSelection(t, { organizers: 1 });
    const client = world.organizers[0]!.client;
    await t.db.update(events).set({ status: 'archived' }).where(eq(events.id, world.event.id));
    expect((await client.get(`/api/events/${world.event.id}/criteria-sets`)).status).toBe(200);
    expect((await client.post(`/api/events/${world.event.id}/criteria-sets`)).status).toBe(409);
  });

  it('ölçüt kümesi olmayan etkinlikte atama yapılamaz', async () => {
    const { event, client } = await bareEvent();
    await setApplicationStage(t, event.id, 'ended');
    await createApplication(t, event.id);
    const response = await client.post(`/api/events/${event.id}/assignments/auto`);
    expect([response.status, response.body.error.code]).toEqual([409, 'INVALID_STATE']);
    expect(await createCriteriaSet(t, event.id, { status: 'draft' })).toBeTruthy();
    expect((await client.post(`/api/events/${event.id}/assignments/auto`)).status).toBe(409);
  });
});

describe('etkinleştirme: ekranda görülen sürüm', () => {
  const put = (
    client: Awaited<ReturnType<typeof bareEvent>>['client'],
    eventId: string,
    setId: string,
    list: unknown[],
  ) => client.request('PUT', `/api/events/${eventId}/criteria-sets/${setId}/criteria`, { criteria: list });

  it('sürüm bilgisi olmadan etkinleştirilemez', async () => {
    const { event, client } = await bareEvent();
    const setId = await draftSet(client, event.id);
    await put(client, event.id, setId, [ok('Ölçüt A', 100)]);
    const response = await client.post(`/api/events/${event.id}/criteria-sets/${setId}/activate`, {});
    expect([response.status, response.body.error.code]).toEqual([400, 'VALIDATION_FAILED']);
    const [row] = await t.db.select().from(criteriaSets).where(eq(criteriaSets.id, setId));
    expect(row?.status).toBe('draft');
  });

  it('kayıt ve liste aynı sürüm özetini verir; içerik değişince özet değişir, aynı içerik özeti korur', async () => {
    const { event, client } = await bareEvent();
    const setId = await draftSet(client, event.id);
    const listed = async () =>
      (await client.get(`/api/events/${event.id}/criteria-sets`)).body.find(
        (set: { id: string }) => set.id === setId,
      ).revision as string;

    const first = await put(client, event.id, setId, [ok('Ölçüt A', 60), ok('Ölçüt B', 40)]);
    expect(first.body.revision).toBe(await listed());
    // Aynı içerik yeniden kaydedilirse (ölçüt kimlikleri yenilense de) özet aynı kalır.
    const again = await put(client, event.id, setId, [ok('Ölçüt A', 60), ok('Ölçüt B', 40)]);
    expect(again.body.revision).toBe(first.body.revision);
    const changed = await put(client, event.id, setId, [ok('Ölçüt A', 50), ok('Ölçüt B', 50)]);
    expect(changed.body.revision).not.toBe(first.body.revision);
    expect(changed.body.revision).toBe(await listed());
  });

  it('başkası taslağı değiştirdiyse eski sürümle etkinleştirme reddedilir; taslak etkinleşmez', async () => {
    const world = await setupSelection(t, { organizers: 2 });
    const [first, second] = world.organizers as [
      (typeof world.organizers)[number],
      (typeof world.organizers)[number],
    ];
    const next = (await first.client.post(`/api/events/${world.event.id}/criteria-sets`)).body.id as string;
    const seen = (await put(first.client, world.event.id, next, [ok('Ölçüt A', 60), ok('Ölçüt B', 40)])).body
      .revision as string;
    // İkinci organizatör, birincinin ekranındaki halin yerine başka bir ağırlık dağılımı kaydeder.
    await put(second.client, world.event.id, next, [ok('Ölçüt A', 30), ok('Ölçüt B', 70)]);

    const stale = await activateSet(first.client, world.event.id, next, seen);
    expect([stale.status, stale.body.error.code]).toEqual([409, 'CONFLICT']);
    expect(stale.body.error.message).toContain('değişti');
    const [row] = await t.db.select().from(criteriaSets).where(eq(criteriaSets.id, next));
    expect(row?.status).toBe('draft');
    expect((await t.db.select().from(criteriaSets).where(eq(criteriaSets.id, world.set.id)))[0]?.status).toBe(
      'active',
    );

    // Güncel sürümü gören, etkinleştirebilir.
    const fresh = await activateSet(first.client, world.event.id, next);
    expect(fresh.status).toBe(200);
  });
});

describe('ölçüt adı ve metin doğrulaması', () => {
  it('aynı görünen ama NFC/NFD yazılmış iki ad ayrı ölçüt sayılmaz', async () => {
    const { event, client } = await bareEvent();
    const setId = await draftSet(client, event.id);
    const name = 'İş birliği';
    const response = await client.request('PUT', `/api/events/${event.id}/criteria-sets/${setId}/criteria`, {
      criteria: [ok(name.normalize('NFC'), 50), ok(name.normalize('NFD'), 50)],
    });
    expect([response.status, response.body.error.code]).toEqual([400, 'VALIDATION_FAILED']);
    expect(await t.db.select().from(criteria).where(eq(criteria.setId, setId))).toHaveLength(0);
  });

  it('ad NFC biçimiyle kaydedilir', async () => {
    const { event, client } = await bareEvent();
    const setId = await draftSet(client, event.id);
    const response = await client.request('PUT', `/api/events/${event.id}/criteria-sets/${setId}/criteria`, {
      criteria: [ok('İş birliği'.normalize('NFD'), 100)],
    });
    expect(response.status).toBe(200);
    const [row] = await t.db.select().from(criteria).where(eq(criteria.setId, setId));
    expect(row?.name).toBe('İş birliği'.normalize('NFC'));
  });

  it('ölçüt adı ve açıklamasındaki NUL karakteri 500 değil, alan hatası verir', async () => {
    const { event, client } = await bareEvent();
    const setId = await draftSet(client, event.id);
    const path = `/api/events/${event.id}/criteria-sets/${setId}/criteria`;
    for (const field of ['name', 'description'] as const) {
      const response = await client.request('PUT', path, {
        criteria: [{ ...ok('Teknik', 100), [field]: 'ab\u0000cd' }],
      });
      expect([response.status, response.body.error.code], field).toEqual([400, 'VALIDATION_FAILED']);
      expect(Object.keys(response.body.error.fields)[0], field).toContain(field);
    }
    expect(await t.db.select().from(criteria).where(eq(criteria.setId, setId))).toHaveLength(0);
  });
});
