import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditLogs, criteria, criteriaSets, juryEvaluations } from '../src/db/schema/index.js';
import { createTestApp, type TestApp } from './support/app.js';
import {
  assignAll,
  createJurySet,
  JURY_CRITERIA,
  scoreAndSubmit,
  scoresAt,
  setupJury,
} from './support/jury.js';

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());

const item = (name: string, weight: number, extra: Record<string, unknown> = {}) => ({
  name,
  description: '',
  minScore: 0,
  maxScore: 10,
  weight,
  ...extra,
});

/** Etkinlik, organizatör ve henüz ölçütü olmayan jüri ekranı. */
async function bare() {
  return setupJury(t, { jurors: 1, games: 1, set: false });
}

async function draft(world: Awaited<ReturnType<typeof bare>>) {
  const created = await world.organizer.client.post(`${world.base}/jury/criteria-sets`, {
    copyFromActive: false,
  });
  expect(created.status).toBe(201);
  return created.body.id as string;
}

async function listSets(world: Awaited<ReturnType<typeof bare>>) {
  const response = await world.organizer.client.get(`${world.base}/jury/criteria-sets`);
  expect(response.status).toBe(200);
  return response.body as {
    id: string;
    status: string;
    revision: string;
    weightTotal: number;
    lockedAt: string | null;
  }[];
}

async function activate(world: Awaited<ReturnType<typeof bare>>, setId: string, revision?: string) {
  const rev = revision ?? (await listSets(world)).find((set) => set.id === setId)?.revision ?? 'yok';
  return world.organizer.client.post(`${world.base}/jury/criteria-sets/${setId}/activate`, { revision: rev });
}

describe('kabul testi 15: jüri ölçütlerinin ağırlığı 100 etmeli', () => {
  it('toplam 100’den azsa etkinleştirme reddedilir, alan hatası toplamı söyler; küme taslak kalır', async () => {
    const world = await bare();
    const setId = await draft(world);
    const save = await world.organizer.client.put(`${world.base}/jury/criteria-sets/${setId}/criteria`, {
      criteria: [item('Oynanış', 60), item('Görsel', 30)],
    });
    expect(save.status).toBe(200);

    const response = await activate(world, setId);
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_FAILED');
    expect(response.body.error.fields.weight[0]).toContain('100');
    expect(response.body.error.fields.weight[0]).toContain('90');
    const [row] = await t.db.select().from(criteriaSets).where(eq(criteriaSets.id, setId));
    expect(row?.status).toBe('draft');
  });

  it('toplam 100’ü aşarsa ve küme boşsa da reddedilir', async () => {
    const world = await bare();
    const setId = await draft(world);
    expect((await activate(world, setId)).status).toBe(400);
    await world.organizer.client.put(`${world.base}/jury/criteria-sets/${setId}/criteria`, {
      criteria: [item('Oynanış', 70), item('Görsel', 50)],
    });
    const response = await activate(world, setId);
    expect(response.status).toBe(400);
    expect(response.body.error.fields.weight[0]).toContain('120');
  });

  it('girdi doğrulaması: ağırlık 1–100 tam sayı, aralık geçerli, ad tekrarsız', async () => {
    const world = await bare();
    const setId = await draft(world);
    const url = `${world.base}/jury/criteria-sets/${setId}/criteria`;
    for (const bad of [
      [item('Oynanış', 0)],
      [item('Oynanış', 101)],
      [item('Oynanış', 33.5)],
      [item('Oynanış', 50, { minScore: 5, maxScore: 5 })],
      [item('Oynanış', 50, { minScore: 6, maxScore: 5 })],
      [item('Oynanış', 50), item('oynanış', 50)],
      [],
    ]) {
      const response = await world.organizer.client.put(url, { criteria: bad });
      expect(response.status, JSON.stringify(bad)).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_FAILED');
    }
    expect(await t.db.select().from(criteria).where(eq(criteria.setId, setId))).toEqual([]);
  });

  it('veritabanı da tek tek ölçütün ağırlığını ve aralığını denetler (API atlansa bile)', async () => {
    const world = await bare();
    const setId = await draft(world);
    const base = { eventId: world.event.id, setId, name: 'Ölçüt', position: 0, minScore: 0, maxScore: 10 };
    await expect(t.db.insert(criteria).values({ ...base, weight: 0 })).rejects.toThrow();
    await expect(t.db.insert(criteria).values({ ...base, weight: 101 })).rejects.toThrow();
    await expect(t.db.insert(criteria).values({ ...base, weight: 50, minScore: 10 })).rejects.toThrow();
    await expect(t.db.insert(criteria).values({ ...base, weight: 100 })).resolves.toBeDefined();
  });

  it('toplamı 100 olan küme etkinleşir; önceki küme eski sürüme geçer; denetim kaydı yazılır', async () => {
    const world = await bare();
    const first = await draft(world);
    await world.organizer.client.put(`${world.base}/jury/criteria-sets/${first}/criteria`, {
      criteria: [item('Oynanış', 60), item('Görsel', 40)],
    });
    expect((await activate(world, first)).status).toBe(200);

    const second = (
      await world.organizer.client.post(`${world.base}/jury/criteria-sets`, { copyFromActive: true })
    ).body.id as string;
    const copied = (await listSets(world)).find((set) => set.id === second);
    expect(copied?.weightTotal).toBe(100);
    expect((await activate(world, second)).status).toBe(200);

    const sets = await listSets(world);
    expect(sets.map((set) => set.status).sort()).toEqual(['active', 'retired']);
    const logs = await t.db.select().from(auditLogs).where(eq(auditLogs.eventId, world.event.id));
    expect(logs.map((log) => log.action)).toContain('jury_criteria_set.activated');
    expect(logs.filter((log) => log.action === 'jury_criteria_set.activated')).toHaveLength(2);
  });

  it('taslak etkinleştirmeden önce başka biri değiştirdiyse eski görüntüyle etkinleşmez', async () => {
    const world = await bare();
    const setId = await draft(world);
    const url = `${world.base}/jury/criteria-sets/${setId}/criteria`;
    await world.organizer.client.put(url, { criteria: [item('Oynanış', 100)] });
    const stale = (await listSets(world))[0]!.revision;
    await world.organizer.client.put(url, { criteria: [item('Oynanış', 50), item('Görsel', 50)] });
    const response = await activate(world, setId, stale);
    expect(response.status).toBe(409);
    expect((await activate(world, setId)).status).toBe(200);
  });

  it('etkin küme düzenlenemez; değişiklik yeni sürümle yapılır', async () => {
    const world = await setupJury(t, { jurors: 1, games: 1 });
    const active = world.set!;
    const response = await world.organizer.client.put(
      `${world.base}/jury/criteria-sets/${active.id}/criteria`,
      {
        criteria: [item('Oynanış', 100)],
      },
    );
    expect(response.status).toBe(409);
    const rows = await t.db.select().from(criteria).where(eq(criteria.setId, active.id));
    expect(rows).toHaveLength(JURY_CRITERIA.length);
  });

  it('ilk puan gönderilince küme kilitlenir; yeni sürüm açılınca eski puanlar sıralamadan çıkar, jüri üyesine boş değerlendirme düşer', async () => {
    const world = await setupJury(t, { jurors: 1, games: 1 });
    const [juror] = world.jurors;
    await assignAll(world.organizer, world.base);
    expect((await listSets(world))[0]!.lockedAt).toBeNull();
    await scoreAndSubmit(juror!, world.base, world.set!, 'Oyun A', 1);
    expect((await listSets(world))[0]!.lockedAt).not.toBeNull();

    const next = (
      await world.organizer.client.post(`${world.base}/jury/criteria-sets`, { copyFromActive: true })
    ).body.id as string;
    const edited = await world.organizer.client.put(`${world.base}/jury/criteria-sets/${next}/criteria`, {
      criteria: [item('Oynanış', 70), item('Görsel', 30)],
    });
    expect(edited.status).toBe(200);
    const response = await activate(world, next);
    expect(response.status).toBe(200);
    expect(response.body.carriedOver).toBe(1);

    const ranking = await world.organizer.client.get(`${world.base}/jury/ranking`);
    expect(ranking.status).toBe(200);
    expect(ranking.body.games[0].score).toBeNull();
    expect(ranking.body.games[0].submitted).toBe(0);
    // Eski sürümle verilen puan silinmez; yalnızca sıralamaya girmez.
    const rows = await t.db.select().from(juryEvaluations).where(eq(juryEvaluations.eventId, world.event.id));
    expect(rows.map((row) => row.status).sort()).toEqual(['draft', 'submitted']);
    const mine = await juror!.client.get(`${world.base}/jury/mine`);
    expect(mine.body.items.filter((entry: { current: boolean }) => entry.current)).toHaveLength(1);
  });

  it('sonuçlar açıklandıktan sonra ölçüt değişmez', async () => {
    const world = await setupJury(t, {
      jurors: 1,
      games: 1,
      settings: { juryResultsAt: new Date(Date.now() - 1000) },
    });
    const next = (
      await world.organizer.client.post(`${world.base}/jury/criteria-sets`, { copyFromActive: true })
    ).body.id as string;
    const response = await activate(world, next);
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('INVALID_STATE');
  });

  it('yalnızca organizatör ölçütleri yönetir; jüri üyesi ve yabancı giremez', async () => {
    const world = await setupJury(t, { jurors: 1, games: 1 });
    const stranger = await t.signIn(await t.createUser());
    for (const client of [world.jurors[0]!.client, stranger]) {
      expect((await client.get(`${world.base}/jury/criteria-sets`)).status).toBe(403);
      expect((await client.post(`${world.base}/jury/criteria-sets`, {})).status).toBe(403);
    }
    expect((await world.organizer.client.get(`${world.base}/jury/criteria-sets`)).status).toBe(200);
  });

  it('başka etkinliğin kümesi bulunamadı döner', async () => {
    const mine = await bare();
    const other = await setupJury(t, { jurors: 1, games: 1 });
    const response = await mine.organizer.client.put(
      `${mine.base}/jury/criteria-sets/${other.set!.id}/criteria`,
      {
        criteria: [item('Oynanış', 100)],
      },
    );
    expect(response.status).toBe(404);
  });

  it('aday seçimi ölçütleri ile jüri ölçütleri birbirinden ayrı tutulur', async () => {
    const world = await bare();
    await createJurySet(t, world.event.id);
    const selection = await world.organizer.client.get(`/api/events/${world.event.id}/criteria-sets`);
    expect(selection.status).toBe(200);
    expect(selection.body).toEqual([]);
    expect(scoresAt({ id: 'x', criteria: [] }, 1)).toEqual({});
  });
});
