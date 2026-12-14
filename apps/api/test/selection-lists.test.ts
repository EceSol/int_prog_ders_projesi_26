import type { Category } from '@gamejam/shared';
import { and, asc, eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  applications,
  applicationStatusHistory,
  auditLogs,
  evaluationScores,
  selectionEntries,
  selectionLists,
} from '../src/db/schema/index.js';
import { createTestApp, type TestApp } from './support/app.js';
import {
  type ApplicationFixture,
  type ApplicationOptions,
  activateSet,
  assignmentOf,
  createApplication,
  rawGet,
  type SelectionWorld,
  setupSelection,
  submitScores,
} from './support/selection-fixtures.js';

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());

type Organizer = SelectionWorld['organizers'][number];
type Scores = number | [number, number];

const base = (world: SelectionWorld) => `/api/events/${world.event.id}`;

interface Entry {
  id: string;
  applicationId: string;
  applicationNumber: number;
  category: Category;
  outcome: 'selected' | 'waitlisted' | 'rejected';
  rank: number;
  score: number;
  breakdown: Record<string, number>;
  isManual: boolean;
  manualReason: string | null;
  fullName: string;
}

/** Başvuruyu verir, iki organizatöre atar ve ikisi de puanı gönderir. Skor tek sayıysa ikisi de aynı puanı verir. */
async function evaluated(world: SelectionWorld, scores: Scores, options: ApplicationOptions = {}) {
  const application = await createApplication(t, world.event.id, options);
  await world.organizers[0]!.client.post(`${base(world)}/assignments/auto`);
  for (const [index, organizer] of world.organizers.slice(0, 2).entries()) {
    const assignment = (await assignmentOf(t, application.id, organizer.id))!;
    const score = Array.isArray(scores) ? scores[index]! : scores;
    const response = await submitScores(organizer.client, world.event.id, assignment.id, world.set, score);
    expect(response.status).toBe(204);
  }
  return application;
}

async function createList(
  world: SelectionWorld,
  reason?: string,
  client: Organizer['client'] = world.organizers[0]!.client,
) {
  return client.post(`${base(world)}/selection-lists`, reason ? { reason } : {});
}

/** Liste özetinde (ekranın gördüğü hâliyle) taslağın kimliği ve içerik sürümü. */
async function seenDraft(world: SelectionWorld) {
  const response = await world.organizers[0]!.client.get(`${base(world)}/selection-lists`);
  const draft = (response.body as { id: string; status: string; revision: string | null }[]).find(
    (item) => item.status === 'draft',
  );
  return draft ? { id: draft.id, revision: draft.revision! } : null;
}

async function detail(world: SelectionWorld, listId: string) {
  const response = await world.organizers[0]!.client.get(`${base(world)}/selection-lists/${listId}`);
  expect(response.status).toBe(200);
  return response.body as {
    status: string;
    version: number;
    correction: boolean;
    entries: Entry[];
    missing: { applicationId: string; assigned: number; submitted: number; required: number }[];
    stale: boolean;
  };
}

const outcomes = (entries: Entry[]) =>
  Object.fromEntries(
    entries.map((entry) => [entry.applicationNumber, `${entry.category}:${entry.rank}:${entry.outcome}`]),
  );

/** Dört programcı (9, 8, 7, 6) ve iki tasarımcı (9, 5). Kontenjan: programcı 2 + 1 yedek, tasarımcı 1 + 1 yedek. */
async function scene(settings: Parameters<typeof setupSelection>[1] = {}) {
  const world = await setupSelection(t, { organizers: 2, required: 2, ...settings });
  const p = [];
  for (const score of [9, 8, 7, 6]) p.push(await evaluated(world, score));
  const d = [];
  for (const score of [9, 5]) d.push(await evaluated(world, score, { category: 'designer' }));
  return { world, p, d };
}

describe('liste oluşturma ve sıralama', () => {
  it('kategori bazında puana göre dizer; asil, yedek ve ret kontenjana göre belirlenir', async () => {
    const { world, p, d } = await scene();
    const created = await createList(world);
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ version: 1, entryCount: 6, correction: false, missing: [] });

    const list = await detail(world, created.body.id);
    expect(list.status).toBe('draft');
    expect(outcomes(list.entries)).toEqual({
      [p[0]!.number]: 'programmer:1:selected',
      [p[1]!.number]: 'programmer:2:selected',
      [p[2]!.number]: 'programmer:3:waitlisted',
      [p[3]!.number]: 'programmer:4:rejected',
      [d[0]!.number]: 'designer:1:selected',
      [d[1]!.number]: 'designer:2:waitlisted',
    });
    const first = list.entries.find((entry) => entry.applicationNumber === p[0]!.number)!;
    expect(first.score).toBe(90);
    expect(first.breakdown).toMatchObject({ base: 90, evaluatorCount: 2, gap: 0, disputed: 0 });
    // Ölçüt başına ortalama (0–100) dökümde durur.
    expect(first.breakdown[`criterion:${world.set.criteria[0]!.id}`]).toBe(90);
  });

  it('aynı girdiyle her seferinde aynı liste çıkar; eski taslak saklanır', async () => {
    const { world } = await scene();
    const first = await createList(world);
    const second = await createList(world);
    expect(second.body.version).toBe(2);
    const [a, b] = [await detail(world, first.body.id), await detail(world, second.body.id)];
    const shape = (entries: Entry[]) =>
      entries.map(({ applicationId, category, outcome, rank, score, breakdown }) => ({
        applicationId,
        category,
        outcome,
        rank,
        score,
        breakdown,
      }));
    expect(a.status).toBe('superseded');
    expect(b.status).toBe('draft');
    expect(shape(b.entries)).toEqual(shape(a.entries));
    const versions = await world.organizers[0]!.client.get(`${base(world)}/selection-lists`);
    expect(
      versions.body.map((row: { version: number; status: string }) => [row.version, row.status]),
    ).toEqual([
      [2, 'draft'],
      [1, 'superseded'],
    ]);
    expect(versions.body[0]).toMatchObject({ selected: 3, waitlisted: 2, rejected: 1 });
  });

  it('gerekli sayıda puanı olmayan başvuru listeye girmez, eksik olarak raporlanır', async () => {
    const { world, p } = await scene();
    const half = await createApplication(t, world.event.id);
    await world.organizers[0]!.client.post(`${base(world)}/assignments/auto`);
    const only = (await assignmentOf(t, half.id, world.organizers[0]!.id))!;
    await submitScores(world.organizers[0]!.client, world.event.id, only.id, world.set, 10);

    const created = await createList(world);
    expect(created.body.missing).toHaveLength(1);
    expect(created.body.missing[0]).toMatchObject({ applicationId: half.id, submitted: 1, required: 2 });
    const list = await detail(world, created.body.id);
    expect(list.entries.map((entry) => entry.applicationId)).not.toContain(half.id);
    expect(list.entries).toHaveLength(p.length + 2);
    expect(list.missing.map((row) => row.applicationId)).toEqual([half.id]);
  });

  it('eşik altındaki başvuru kontenjan boş olsa da ret olur', async () => {
    const world = await setupSelection(t, { organizers: 2, settings: { scoreThreshold: 60 } });
    const high = await evaluated(world, 8);
    const low = await evaluated(world, 5);
    const list = await detail(world, (await createList(world)).body.id);
    expect(outcomes(list.entries)).toEqual({
      [high.number]: 'programmer:1:selected',
      [low.number]: 'programmer:2:rejected',
    });
    expect(list.entries.find((entry) => entry.applicationId === low.id)?.breakdown.belowThreshold).toBe(1);
  });

  it('öncelikli sınıf ve önceki ret puanı eklenir; temel puan dökümde ayrı kalır', async () => {
    const world = await setupSelection(t, {
      organizers: 2,
      capacity: { programmer: [1, 1], designer: [1, 1] },
    });
    // Önceki yıl aynı öğrenci numarasıyla reddedilmiş.
    const past = await t.createEvent();
    await createApplication(t, past.id, { status: 'rejected', studentNo: '20230001' });
    const plain = await evaluated(world, [7, 8]);
    const classYear = await evaluated(world, 7, { classYear: 2 }); // 70 + 5
    const returning = await evaluated(world, 6, { studentNo: '20230001' }); // 60 + 5
    const list = await detail(world, (await createList(world)).body.id);
    const byId = new Map(list.entries.map((entry) => [entry.applicationId, entry]));

    // 75'te eşitlik: öncelik puanı olan (sınıf) önce gelir.
    expect(byId.get(classYear.id)).toMatchObject({ score: 75, rank: 1, outcome: 'selected' });
    expect(byId.get(plain.id)).toMatchObject({ score: 75, rank: 2, outcome: 'waitlisted' });
    expect(byId.get(classYear.id)?.breakdown).toMatchObject({
      base: 70,
      priorityClass: 1,
      priorityClassPoints: 5,
    });
    expect(byId.get(returning.id)).toMatchObject({ score: 65, rank: 3, outcome: 'rejected' });
    expect(byId.get(returning.id)?.breakdown).toMatchObject({
      base: 60,
      previousRejection: 1,
      previousRejectionPoints: 5,
    });
  });

  it('eşit puanda eşitlik bozucular ayardaki sırayla bakar', async () => {
    const world = await setupSelection(t, {
      organizers: 2,
      capacity: { programmer: [9, 0], designer: [1, 0] },
      settings: { tieBreakers: ['priority', 'gpa', 'submitted_at'] },
    });
    const early = new Date('2026-03-01T08:00:00Z');
    const late = new Date('2026-03-02T08:00:00Z');
    const plain = await evaluated(world, [7, 8], { gpa: 3.9 });
    const prioritized = await evaluated(world, 7, { classYear: 2, gpa: 2.0 }); // 70 + 5 = 75
    const gpaLow = await evaluated(world, 6, { classYear: 1, gpa: 2.5 });
    const gpaHigh = await evaluated(world, 6, { classYear: 1, gpa: 3.5 });
    const lateOne = await evaluated(world, 5, { gpa: 3, submittedAt: late });
    const earlyOne = await evaluated(world, 5, { gpa: 3, submittedAt: early });
    const sameA = await evaluated(world, 4, { gpa: 3, submittedAt: early });
    const sameB = await evaluated(world, 4, { gpa: 3, submittedAt: early });

    const list = await detail(world, (await createList(world)).body.id);
    const order = list.entries.map((entry) => entry.applicationId);
    // 75: öncelik puanı olan önce. 60: not ortalaması yüksek önce. 50: erken başvuran önce. 40: başvuru numarası.
    expect(order).toEqual([
      prioritized.id,
      plain.id,
      gpaHigh.id,
      gpaLow.id,
      earlyOne.id,
      lateOne.id,
      sameA.id,
      sameB.id,
    ]);
  });

  it('değerlendiriciler arası fark büyükse "tartışmalı" işaretlenir', async () => {
    const world = await setupSelection(t, { organizers: 2 });
    const wide = await evaluated(world, [10, 5]); // 100 ile 50: fark 50 > 30
    const narrow = await evaluated(world, [8, 7]);
    const list = await detail(world, (await createList(world)).body.id);
    expect(list.entries.find((entry) => entry.applicationId === wide.id)?.breakdown).toMatchObject({
      gap: 50,
      disputed: 1,
    });
    expect(list.entries.find((entry) => entry.applicationId === narrow.id)?.breakdown.disputed).toBe(0);
  });

  it('değerlendirmesi biten başvuru yoksa liste oluşmaz; ölçüt kümesi yoksa da', async () => {
    const world = await setupSelection(t, { organizers: 2 });
    await createApplication(t, world.event.id);
    const response = await createList(world);
    expect([response.status, response.body.error.code]).toEqual([409, 'INVALID_STATE']);
  });
});

describe('önceki ret kuralı listede', () => {
  it('yalnızca kuralın saydığı durumlar puan alır', async () => {
    const world = await setupSelection(t, {
      organizers: 2,
      capacity: { programmer: [9, 0], designer: [1, 0] },
    });
    const past = await t.createEvent();
    const rules: [string, boolean][] = [
      ['rejected', true],
      ['quota_filled', true],
      ['ineligible', false],
      ['declined', false],
      ['withdrawn', false],
      ['left', false],
      ['cancelled', false],
    ];
    const people: { status: string; counts: boolean; application: ApplicationFixture }[] = [];
    for (const [index, [status, counts]] of rules.entries()) {
      const studentNo = String(30_000_000 + index);
      await createApplication(t, past.id, { status: status as 'rejected', studentNo });
      people.push({ status, counts, application: await evaluated(world, 5, { studentNo }) });
    }
    const list = await detail(world, (await createList(world)).body.id);
    for (const { status, counts, application } of people) {
      const entry = list.entries.find((row) => row.applicationId === application.id)!;
      expect(entry.breakdown.previousRejection, status).toBe(counts ? 1 : 0);
      expect(entry.score, status).toBe(counts ? 55 : 50);
    }
  });
});

describe('elle değişiklik', () => {
  it('gerekçe zorunlu; kayıt elle işaretlenir ve denetim kaydı yazılır', async () => {
    const { world, p } = await scene();
    const created = (await createList(world)).body.id as string;
    const list = await detail(world, created);
    const second = list.entries.find((entry) => entry.applicationId === p[1]!.id)!;
    const path = `${base(world)}/selection-lists/${created}/entries/${second.id}`;
    const client = world.organizers[1]!.client;

    for (const body of [
      { outcome: 'rejected' },
      { outcome: 'rejected', reason: '' },
      { outcome: 'rejected', reason: 'kısa' },
    ]) {
      const refused = await client.patch(path, body);
      expect([refused.status, refused.body.error.code], JSON.stringify(body)).toEqual([
        400,
        'VALIDATION_FAILED',
      ]);
    }
    expect((await client.patch(path, { outcome: 'bilinmez', reason: 'Geçerli gerekçe' })).status).toBe(400);
    expect((await detail(world, created)).entries.some((entry) => entry.isManual)).toBe(false);

    expect(
      (await client.patch(path, { outcome: 'rejected', reason: 'Disiplin sorunu bildirildi' })).status,
    ).toBe(204);
    const moved = (await detail(world, created)).entries.find((entry) => entry.id === second.id)!;
    expect(moved).toMatchObject({
      outcome: 'rejected',
      isManual: true,
      manualReason: 'Disiplin sorunu bildirildi',
      rank: 2, // hesaplanan sıra değişmez
    });
    const logs = await t.db
      .select()
      .from(auditLogs)
      .where(and(eq(auditLogs.action, 'selection_entry.moved'), eq(auditLogs.eventId, world.event.id)));
    expect(logs.find((log) => log.entityId === p[1]!.id)).toMatchObject({
      actorId: world.organizers[1]!.id,
      reason: 'Disiplin sorunu bildirildi',
      details: { from: 'selected', to: 'rejected' },
    });
    // Aynı gruba "taşıma" anlamsız.
    expect((await client.patch(path, { outcome: 'rejected', reason: 'Yine aynı yere' })).status).toBe(409);
  });

  it('kontenjanı dolu gruba kimse eklenemez; yer açılınca asil ↔ yedek değişimi olur', async () => {
    const { world, p } = await scene();
    const created = (await createList(world)).body.id as string;
    const entries = (await detail(world, created)).entries;
    const entryOf = (number: number) => entries.find((entry) => entry.applicationNumber === number)!;
    const move = (number: number, outcome: string) =>
      world.organizers[0]!.client.patch(
        `${base(world)}/selection-lists/${created}/entries/${entryOf(number).id}`,
        {
          outcome,
          reason: 'Komisyon kararıyla değişti',
        },
      );

    // Asil kontenjanı (2) dolu; yedek (1) dolu.
    const full = await move(p[2]!.number, 'selected');
    expect([full.status, full.body.error.code]).toEqual([409, 'INVALID_STATE']);
    expect(full.body.error.message).toContain('kontenjanı dolu');
    expect((await move(p[1]!.number, 'waitlisted')).status).toBe(409);
    // Önce yedekten biri çıkarılır, sonra asil yedeğe, yedek asile alınır.
    expect((await move(p[2]!.number, 'rejected')).status).toBe(204);
    expect((await move(p[1]!.number, 'waitlisted')).status).toBe(204);
    expect((await move(p[3]!.number, 'selected')).status).toBe(204);
    const after = await detail(world, created);
    expect(outcomes(after.entries)).toMatchObject({
      [p[0]!.number]: 'programmer:1:selected',
      [p[1]!.number]: 'programmer:2:waitlisted',
      [p[2]!.number]: 'programmer:3:rejected',
      [p[3]!.number]: 'programmer:4:selected',
    });
    expect(after.entries.filter((entry) => entry.isManual)).toHaveLength(3);
  });

  it('eşik altındaki başvuru gerekçeyle asile alınabilir', async () => {
    const world = await setupSelection(t, { organizers: 2, settings: { scoreThreshold: 60 } });
    const low = await evaluated(world, 5);
    const created = (await createList(world)).body.id as string;
    const [entry] = (await detail(world, created)).entries;
    expect(entry).toMatchObject({ outcome: 'rejected' });
    const response = await world.organizers[0]!.client.patch(
      `${base(world)}/selection-lists/${created}/entries/${entry!.id}`,
      { outcome: 'selected', reason: 'Portfolyosu çok güçlü' },
    );
    expect(response.status).toBe(204);
    const moved = (await detail(world, created)).entries[0]!;
    expect(moved).toMatchObject({ applicationId: low.id, outcome: 'selected', isManual: true });
    expect(moved.breakdown.belowThreshold).toBe(1);
  });
});

describe('kesinleştirme', () => {
  const finalize = (world: SelectionWorld, listId: string, body: object = {}) =>
    world.organizers[0]!.client.post(`${base(world)}/selection-lists/${listId}/finalize`, body);

  it('başvuruların durumları listeye uyar, her geçişin kaydı yazılır; liste dondurulur', async () => {
    const { world, p, d } = await scene();
    const created = (await createList(world)).body.id as string;
    const response = await finalize(world, created);
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      version: 1,
      applied: 6,
      skipped: [],
      missingCount: 0,
      forced: false,
    });

    const statusOf = async (id: string) =>
      (await t.db.select().from(applications).where(eq(applications.id, id)))[0]?.status;
    expect(await Promise.all([...p, ...d].map((application) => statusOf(application.id)))).toEqual([
      'selected',
      'selected',
      'waitlisted',
      'rejected',
      'selected',
      'waitlisted',
    ]);
    const history = await t.db
      .select()
      .from(applicationStatusHistory)
      .where(
        and(
          eq(applicationStatusHistory.applicationId, p[0]!.id),
          eq(applicationStatusHistory.toStatus, 'selected'),
        ),
      );
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({ fromStatus: 'in_review', actorId: world.organizers[0]!.id });
    expect(history[0]?.reason).toContain('sürüm 1');
    const [row] = await t.db.select().from(selectionLists).where(eq(selectionLists.id, created));
    expect(row).toMatchObject({ status: 'final', finalizedBy: world.organizers[0]!.id });
    expect(row?.finalizedAt).not.toBeNull();
  });

  it('eksik değerlendirme varsa reddedilir; yalnızca gerekçeyle zorlanabilir', async () => {
    const { world, p } = await scene();
    const half = await createApplication(t, world.event.id);
    await world.organizers[0]!.client.post(`${base(world)}/assignments/auto`);
    const created = (await createList(world)).body.id as string;

    const refused = await finalize(world, created);
    expect([refused.status, refused.body.error.code]).toEqual([409, 'INVALID_STATE']);
    expect(refused.body.error.message).toContain('1 başvurunun değerlendirmesi eksik');
    // force tek başına yetmez, gerekçe şart.
    expect((await finalize(world, created, { force: true })).status).toBe(400);
    expect((await finalize(world, created, { force: true, reason: 'kısa' })).status).toBe(400);
    expect((await t.db.select().from(selectionLists).where(eq(selectionLists.id, created)))[0]?.status).toBe(
      'draft',
    );

    const forced = await finalize(world, created, {
      force: true,
      reason: 'Süre doldu, eksik değerlendirme sonra',
    });
    expect(forced.status).toBe(200);
    expect(forced.body).toMatchObject({ missingCount: 1, forced: true, applied: 6 });
    // Eksik başvuru listede değildi: durumu değişmedi.
    expect((await t.db.select().from(applications).where(eq(applications.id, half.id)))[0]?.status).toBe(
      'in_review',
    );
    expect((await t.db.select().from(applications).where(eq(applications.id, p[0]!.id)))[0]?.status).toBe(
      'selected',
    );
    const [log] = await t.db
      .select()
      .from(auditLogs)
      .where(and(eq(auditLogs.action, 'selection_list.finalized'), eq(auditLogs.eventId, world.event.id)));
    expect(log).toMatchObject({
      reason: 'Süre doldu, eksik değerlendirme sonra',
      details: { forced: true, missing: 1 },
    });
  });

  it('kesinleşen liste sonradan değişmez: puan, ölçüt, ayar ve elle değişiklik denemeleri sonuç vermez', async () => {
    const { world, p } = await scene();
    const created = (await createList(world)).body.id as string;
    await finalize(world, created);
    const before = await detail(world, created);
    expect(before.status).toBe('final');

    // Puanlar veritabanında bile değişse liste aynı kalır.
    const scores = await t.db.select().from(evaluationScores);
    await t.db.update(evaluationScores).set({ score: 0 }).where(eq(evaluationScores.eventId, world.event.id));
    expect(scores.length).toBeGreaterThan(0);
    // Yeni ölçüt sürümü etkinleşse de.
    const next = (await world.organizers[0]!.client.post(`${base(world)}/criteria-sets`)).body.id as string;
    await activateSet(world.organizers[0]!.client, world.event.id, next);
    const after = await detail(world, created);
    expect(after.entries).toEqual(before.entries);
    expect(after.version).toBe(1);

    // Elle değişiklik, yeniden kesinleştirme ve gerekçesiz yeni liste reddedilir.
    const entry = after.entries.find((row) => row.applicationId === p[0]!.id)!;
    const move = await world.organizers[0]!.client.patch(
      `${base(world)}/selection-lists/${created}/entries/${entry.id}`,
      {
        outcome: 'rejected',
        reason: 'Sonradan değiştirme denemesi',
      },
    );
    expect([move.status, move.body.error.code]).toEqual([409, 'INVALID_STATE']);
    expect((await finalize(world, created)).status).toBe(409);
    const noReason = await createList(world);
    expect([noReason.status, noReason.body.error.code]).toEqual([400, 'VALIDATION_FAILED']);
    expect(noReason.body.error.fields.reason).toBeDefined();
    const rows = await t.db.select().from(selectionEntries).where(eq(selectionEntries.listId, created));
    expect(rows.map((row) => row.outcome).sort()).toEqual(before.entries.map((row) => row.outcome).sort());
  });

  it('etkinlikte tek kesin liste olur; düzeltme sürümü eskisini saklayarak devralır', async () => {
    const { world, p } = await scene();
    const first = (await createList(world)).body.id as string;
    await finalize(world, first);

    const created = await createList(world, 'Yedek sırası yanlış hesaplanmış');
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ version: 2, correction: true, entryCount: 6 });
    const draft = await detail(world, created.body.id);
    expect(draft).toMatchObject({ status: 'draft', correction: true });
    const original = await detail(world, first);
    // Düzeltme taslağı kesin listenin kopyasıdır (yeniden hesaplanmaz).
    expect(
      draft.entries.map(({ applicationId, outcome, rank, score }) => ({
        applicationId,
        outcome,
        rank,
        score,
      })),
    ).toEqual(
      original.entries.map(({ applicationId, outcome, rank, score }) => ({
        applicationId,
        outcome,
        rank,
        score,
      })),
    );

    // p[2] yedekten çıkarılıp p[1] yedeğe alınır; yeni liste kesinleşince eskisi 'superseded' olur.
    const entryOf = (number: number) => draft.entries.find((entry) => entry.applicationNumber === number)!;
    const move = (number: number, outcome: string) =>
      world.organizers[0]!.client.patch(
        `${base(world)}/selection-lists/${created.body.id}/entries/${entryOf(number).id}`,
        {
          outcome,
          reason: 'Düzeltme: sıra hatası',
        },
      );
    expect((await move(p[2]!.number, 'rejected')).status).toBe(204);
    expect((await move(p[1]!.number, 'waitlisted')).status).toBe(204);

    const done = await finalize(world, created.body.id);
    expect(done.status).toBe(200);
    // p[1]: selected → waitlisted uygulanır. p[2]: waitlisted → rejected durum makinesince yasak: yapılmaz, raporlanır.
    expect(done.body.applied).toBe(1);
    expect(done.body.skipped).toEqual([
      expect.objectContaining({ applicationNumber: p[2]!.number, from: 'waitlisted', to: 'rejected' }),
    ]);
    const finals = await t.db
      .select()
      .from(selectionLists)
      .where(and(eq(selectionLists.eventId, world.event.id), eq(selectionLists.status, 'final')));
    expect(finals.map((row) => row.version)).toEqual([2]);
    expect((await detail(world, first)).status).toBe('superseded');
    // Eski sürümün kayıtları saklanır.
    const stored = (entries: Entry[]) =>
      entries.map(({ applicationId, outcome, rank, score, breakdown }) => ({
        applicationId,
        outcome,
        rank,
        score,
        breakdown,
      }));
    expect(stored((await detail(world, first)).entries)).toEqual(stored(original.entries));
    const statusOf = async (id: string) =>
      (await t.db.select().from(applications).where(eq(applications.id, id)))[0]?.status;
    expect(await statusOf(p[1]!.id)).toBe('waitlisted');
    expect(await statusOf(p[2]!.id)).toBe('waitlisted');
    expect(await statusOf(p[0]!.id)).toBe('selected');
  });

  it('davet edilmiş başvurunun durumu düzeltmeyle kendiliğinden düşmez', async () => {
    const { world, p } = await scene();
    const first = (await createList(world)).body.id as string;
    await finalize(world, first);
    await t.db.update(applications).set({ status: 'invited' }).where(eq(applications.id, p[1]!.id));

    const correction = (await createList(world, 'Eşik değişti, düzeltme')).body.id as string;
    const draft = await detail(world, correction);
    const entry = (number: number) => draft.entries.find((row) => row.applicationNumber === number)!;
    const move = (number: number, outcome: string) =>
      world.organizers[0]!.client.patch(
        `${base(world)}/selection-lists/${correction}/entries/${entry(number).id}`,
        {
          outcome,
          reason: 'Düzeltme kararı',
        },
      );
    await move(p[2]!.number, 'rejected');
    await move(p[1]!.number, 'waitlisted');
    const done = await finalize(world, correction);
    expect(done.body.applied).toBe(0);
    expect(done.body.skipped.map((row: { applicationNumber: number }) => row.applicationNumber)).toEqual(
      [p[1]!.number, p[2]!.number].sort((a, b) => a - b),
    );
    expect((await t.db.select().from(applications).where(eq(applications.id, p[1]!.id)))[0]?.status).toBe(
      'invited',
    );
  });

  it('hiçbir değerlendiricisi atanmamış doğrulanmış başvuru da eksik sayılır; gerekçesiz kesinleşmez', async () => {
    const { world } = await scene();
    // Atama yapılmadan önce açılmış başvuru: kimseye atanmadı, durumu 'verified'.
    const unassigned = await createApplication(t, world.event.id, { status: 'verified' });
    const created = await createList(world);
    expect(created.body.missing).toHaveLength(1);
    expect(created.body.missing[0]).toMatchObject({
      applicationId: unassigned.id,
      assigned: 0,
      submitted: 0,
      required: 2,
    });
    const draft = await detail(world, created.body.id);
    expect(draft.missing).toMatchObject([{ applicationId: unassigned.id, assigned: 0 }]);

    const refused = await finalize(world, created.body.id);
    expect([refused.status, refused.body.error.code]).toEqual([409, 'INVALID_STATE']);
    expect(refused.body.error.message).toContain('1 başvurunun değerlendirmesi eksik');

    const forced = await finalize(world, created.body.id, { force: true, reason: 'Atama sonra yapılacak' });
    expect(forced.body).toMatchObject({ missingCount: 1, forced: true });
    expect(
      (await t.db.select().from(applications).where(eq(applications.id, unassigned.id)))[0]?.status,
    ).toBe('verified');
  });

  it('taslak açıldıktan sonra puanı tamamlanan aday listede yoksa taslak güncel değildir, kesinleşmez', async () => {
    const { world, p } = await scene();
    const [a, b] = world.organizers as [Organizer, Organizer];
    const late = await createApplication(t, world.event.id);
    await a.client.post(`${base(world)}/assignments/auto`);
    await submitScores(a.client, world.event.id, (await assignmentOf(t, late.id, a.id))!.id, world.set, 10);

    const created = (await createList(world)).body.id as string;
    const before = await detail(world, created);
    expect(before.stale).toBe(false);
    expect(before.missing.map((row) => row.applicationId)).toEqual([late.id]);

    // Taslaktan sonra son puan gelir: eksik listesi boşalır ama aday taslakta yok.
    await submitScores(b.client, world.event.id, (await assignmentOf(t, late.id, b.id))!.id, world.set, 10);
    const after = await detail(world, created);
    expect(after.missing).toHaveLength(0);
    expect(after.entries.map((entry) => entry.applicationId)).not.toContain(late.id);
    expect(after.stale).toBe(true);

    for (const body of [{}, { force: true, reason: 'Yine de kesinleştir' }]) {
      const refused = await finalize(world, created, body);
      expect([refused.status, refused.body.error.code]).toEqual([409, 'INVALID_STATE']);
      expect(refused.body.error.message).toContain('yeniden hesapla');
    }
    expect((await t.db.select().from(selectionLists).where(eq(selectionLists.id, created)))[0]?.status).toBe(
      'draft',
    );
    expect((await t.db.select().from(applications).where(eq(applications.id, late.id)))[0]?.status).toBe(
      'in_review',
    );

    // Yeniden hesaplanınca aday listeye girer ve kesinleştirme olur.
    const fresh = (await createList(world)).body.id as string;
    const renewed = await detail(world, fresh);
    expect(renewed.stale).toBe(false);
    expect(renewed.entries.map((entry) => entry.applicationId)).toContain(late.id);
    expect(renewed.entries).toHaveLength(p.length + 3);
    expect((await finalize(world, fresh)).status).toBe(200);
  });

  it('değerlendirmeden çıkan aday da taslağı güncel olmaktan çıkarır', async () => {
    const { world, p } = await scene();
    const created = (await createList(world)).body.id as string;
    expect((await detail(world, created)).stale).toBe(false);
    await t.db.update(applications).set({ status: 'withdrawn' }).where(eq(applications.id, p[0]!.id));
    expect((await detail(world, created)).stale).toBe(true);
    expect((await finalize(world, created)).status).toBe(409);
  });

  it('ölçüt sürümü değişmiş taslak güncel değil sayılır', async () => {
    const { world } = await scene();
    const created = (await createList(world)).body.id as string;
    const next = (await world.organizers[0]!.client.post(`${base(world)}/criteria-sets`)).body.id as string;
    await activateSet(world.organizers[0]!.client, world.event.id, next);
    expect((await detail(world, created)).stale).toBe(true);
  });

  it('liste özeti, elle taşınan kayıt sayısını verir: yeni liste açılınca bunlar kaybolur', async () => {
    const { world, p } = await scene();
    const created = (await createList(world)).body.id as string;
    const entry = (await detail(world, created)).entries.find((item) => item.applicationId === p[1]!.id)!;
    const client = world.organizers[0]!.client;
    const summaryOf = async (id: string) =>
      (await client.get(`${base(world)}/selection-lists`)).body.find(
        (item: { id: string }) => item.id === id,
      );

    expect((await summaryOf(created)).manual).toBe(0);
    const moved = await client.patch(`${base(world)}/selection-lists/${created}/entries/${entry.id}`, {
      outcome: 'rejected',
      reason: 'Disiplin sorunu bildirildi',
    });
    expect(moved.status).toBe(204);
    expect((await summaryOf(created)).manual).toBe(1);

    const replacement = (await createList(world)).body.id as string;
    expect((await summaryOf(created)).status).toBe('superseded');
    expect((await summaryOf(replacement)).manual).toBe(0);
  });

  it('ölçüt sürümü değişmiş taslak kesinleştirilemez; boş ve yabancı liste de olmaz', async () => {
    const { world } = await scene();
    const created = (await createList(world)).body.id as string;
    const next = (await world.organizers[0]!.client.post(`${base(world)}/criteria-sets`)).body.id as string;
    await activateSet(world.organizers[0]!.client, world.event.id, next);
    const stale = await finalize(world, created);
    expect([stale.status, stale.body.error.code]).toEqual([409, 'INVALID_STATE']);
    expect(stale.body.error.message).toContain('Ölçüt sürümü değişti');

    const other = await scene();
    expect((await finalize(world, randomUUID())).status).toBe(404);
    const foreign = (await createList(other.world)).body.id as string;
    expect((await finalize(world, foreign)).status).toBe(404);
  });
});

describe('CSV dışa aktarma', () => {
  async function exported() {
    const world = await setupSelection(t, {
      organizers: 2,
      capacity: { programmer: [9, 0], designer: [1, 0] },
    });
    const names = [
      '=HYPERLINK("http://kotu.test";"tıkla")',
      '+90 555 000',
      '-2+3',
      '@SUM(A1)',
      '\t=1+1',
      'Çağrı Şahin; "Jr"',
    ];
    for (const [index, fullName] of names.entries()) await evaluated(world, 9 - index, { fullName });
    const listId = (await createList(world)).body.id as string;
    const response = await rawGet(
      t,
      world.organizers[0]!.client,
      `${base(world)}/selection-lists/${listId}/export`,
    );
    return { world, listId, response };
  }

  it('Excel için UTF-8 işaretli, noktalı virgül ayraçlı, indirilebilir dosya döner', async () => {
    const { response } = await exported();
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/csv; charset=utf-8');
    expect(response.headers.get('content-disposition')).toBe('attachment; filename="secim-listesi-v1.csv"');
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  it('formül gibi okunabilecek ad hücreleri etkisizleştirilir, Türkçe karakter bozulmaz', async () => {
    const { response } = await exported();
    // Gövde ham metin olarak okunur: BOM silinmemeli.
    const raw = response.text;
    expect([...response.bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(raw.startsWith('﻿')).toBe(true);
    const lines = raw.slice(1).split('\r\n').filter(Boolean);
    expect(lines[0]).toBe(
      'Kategori;Sonuç;Sıra;Başvuru no;Ad soyad;Sınıf;Not ortalaması;Toplam puan;Temel puan;Öncelik puanı;İşaretler;Elle değişiklik gerekçesi',
    );
    const cells = lines.slice(1).map((line) => line.split(';'));
    const text = lines.join('\n');
    for (const dangerous of ['=HYPERLINK', '+90 555 000', '-2+3', '@SUM(A1)']) {
      expect(text).toContain(`'${dangerous}`);
      // Tırnak işaretsiz haliyle hiçbir hücre tehlikeli karakterle başlamaz.
      expect(cells.some((row) => row[4]?.startsWith(dangerous))).toBe(false);
    }
    expect(cells.some((row) => row[4]?.startsWith("'\t=1+1"))).toBe(true);
    // Ayraç ve çift tırnak içeren ad tırnaklanır.
    expect(text).toContain('"Çağrı Şahin; ""Jr"""');
    for (const row of cells) {
      // Hiçbir hücre =, +, -, @ ile başlamaz (sayılar hariç: başlarında eksi olmaz).
      for (const cell of row.map((value) => value.replace(/^"/, ''))) {
        expect(/^[=+\-@\t\r]/.test(cell), cell).toBe(false);
      }
    }
  });

  it('indirme denetim kaydına yazılır; yabancı etkinliğin listesi indirilemez', async () => {
    const { world, listId } = await exported();
    const logs = await t.db
      .select()
      .from(auditLogs)
      .where(and(eq(auditLogs.action, 'selection_list.exported'), eq(auditLogs.eventId, world.event.id)));
    expect(logs.find((log) => log.entityId === listId)).toMatchObject({
      eventId: world.event.id,
      actorId: world.organizers[0]!.id,
    });
    const other = await setupSelection(t, { organizers: 1 });
    const response = await other.organizers[0]!.client.get(`${base(other)}/selection-lists/${listId}/export`);
    expect(response.status).toBe(404);
    // Eğitmen ve jüri indiremez.
    for (const role of ['instructor', 'jury'] as const) {
      const user = await t.createUser();
      await t.grant(user.id, world.event.id, role);
      const client = await t.signIn(user);
      expect((await client.get(`${base(world)}/selection-lists/${listId}/export`)).status, role).toBe(403);
    }
  });
});

describe('etkinlik sınırı', () => {
  it('başka etkinliğin listesi ve kaydı hiçbir uçtan görülemez ya da değiştirilemez', async () => {
    const { world } = await scene();
    const listId = (await createList(world)).body.id as string;
    const entry = (await detail(world, listId)).entries[0]!;
    const other = await setupSelection(t, { organizers: 1 });
    const client = other.organizers[0]!.client;
    expect((await client.get(`${base(other)}/selection-lists/${listId}`)).status).toBe(404);
    const move = await client.patch(`${base(other)}/selection-lists/${listId}/entries/${entry.id}`, {
      outcome: 'rejected',
      reason: 'Başka etkinlikten deneme',
    });
    expect(move.status).toBe(404);
    expect((await client.post(`${base(other)}/selection-lists/${listId}/finalize`, {})).status).toBe(404);
    // Kendi etkinliğinin listesinde başka listenin kaydı da bulunamadı döner.
    const mine = await scene();
    const mineList = (await createList(mine.world)).body.id as string;
    const cross = await mine.world.organizers[0]!.client.patch(
      `${base(mine.world)}/selection-lists/${mineList}/entries/${entry.id}`,
      { outcome: 'rejected', reason: 'Yanlış liste kaydı' },
    );
    expect(cross.status).toBe(404);
    const [row] = await t.db.select().from(selectionEntries).where(eq(selectionEntries.id, entry.id));
    expect(row?.isManual).toBe(false);
  });

  it('eşit olmayan puanlar listede sıra numaralarını bozmaz: her kategoride 1..n', async () => {
    const { world } = await scene();
    const listId = (await createList(world)).body.id as string;
    const rows = await t.db
      .select()
      .from(selectionEntries)
      .where(eq(selectionEntries.listId, listId))
      .orderBy(asc(selectionEntries.category), asc(selectionEntries.rank));
    expect(rows.map((row) => `${row.category}:${row.rank}`)).toEqual([
      'designer:1',
      'designer:2',
      'programmer:1',
      'programmer:2',
      'programmer:3',
      'programmer:4',
    ]);
  });
});

describe('yeni liste, ekranda görülen taslağın yerine geçer', () => {
  const create = (world: SelectionWorld, expectedDraft: unknown, client?: Organizer['client']) =>
    (client ?? world.organizers[0]!.client).post(`${base(world)}/selection-lists`, { expectedDraft });

  it('taslak yokken "taslak yok" beklenir; taslak varsa uyuşmaz ve hiçbir şey değişmez', async () => {
    const { world } = await scene();
    expect(await seenDraft(world)).toBeNull();
    const first = await create(world, null);
    expect(first.status).toBe(201);

    const second = await create(world, null);
    expect([second.status, second.body.error.code]).toEqual([409, 'CONFLICT']);
    // Mevcut taslak yerinde: yeni sürüm açılmadı, eskisi "yerine geçti" olmadı.
    const lists = await t.db.select().from(selectionLists).where(eq(selectionLists.eventId, world.event.id));
    expect(lists.map((row) => [row.version, row.status])).toEqual([[1, 'draft']]);
  });

  it('görülen taslağın kimliği ve sürümü uyuşursa yerine yenisi geçer', async () => {
    const { world } = await scene();
    await createList(world);
    const seen = await seenDraft(world);
    expect(seen?.revision).toMatch(/^[0-9a-f]{32}$/);
    const response = await create(world, seen);
    expect(response.status).toBe(201);
    expect(response.body.version).toBe(2);
    const lists = await t.db.select().from(selectionLists).where(eq(selectionLists.eventId, world.event.id));
    expect(lists.map((row) => [row.version, row.status]).sort()).toEqual([
      [1, 'superseded'],
      [2, 'draft'],
    ]);
  });

  it('sen bakarken başkası yeni taslak açtıysa onun taslağı sessizce silinmez', async () => {
    const { world } = await scene();
    const mine = world.organizers[0]!;
    const other = world.organizers[1]!;
    await createList(world);
    const seen = await seenDraft(world);
    // Öteki organizatör, sen sayfa açıkken yeni taslak açtı.
    const newer = await createList(world, undefined, other.client);
    expect(newer.status).toBe(201);

    const response = await create(world, seen, mine.client);
    expect([response.status, response.body.error.code]).toEqual([409, 'CONFLICT']);
    const [row] = await t.db.select().from(selectionLists).where(eq(selectionLists.id, newer.body.id));
    expect(row?.status).toBe('draft');
  });

  it('taslakta elle değişiklik yapıldıysa görülen sürüm eskir', async () => {
    const { world, p } = await scene();
    const created = (await createList(world)).body.id as string;
    const seen = await seenDraft(world);
    const entry = (await detail(world, created)).entries.find((item) => item.applicationId === p[1]!.id)!;
    const moved = await world.organizers[1]!.client.patch(
      `${base(world)}/selection-lists/${created}/entries/${entry.id}`,
      { outcome: 'rejected', reason: 'Disiplin sorunu bildirildi' },
    );
    expect(moved.status).toBe(204);

    const stale = await create(world, seen);
    expect([stale.status, stale.body.error.code]).toEqual([409, 'CONFLICT']);
    // Güncel sürümle devam edilebilir.
    expect((await create(world, await seenDraft(world))).status).toBe(201);
  });

  it('alan hiç gönderilmezse denetim yapılmaz; bozuk biçim reddedilir', async () => {
    const { world } = await scene();
    await createList(world);
    expect((await createList(world)).status).toBe(201);
    for (const bad of [{ id: 'kimlik-degil', revision: 'x' }, { id: randomUUID() }, 'taslak']) {
      const response = await create(world, bad);
      expect([response.status, response.body.error.code], JSON.stringify(bad)).toEqual([
        400,
        'VALIDATION_FAILED',
      ]);
    }
  });

  it('özette yalnızca taslağın sürümü bulunur', async () => {
    const { world } = await scene();
    const created = (await createList(world)).body.id as string;
    await world.organizers[0]!.client.post(`${base(world)}/selection-lists/${created}/finalize`, {});
    const summaries = (await world.organizers[0]!.client.get(`${base(world)}/selection-lists`)).body as {
      status: string;
      revision: string | null;
    }[];
    expect(summaries.map((row) => [row.status, row.revision])).toEqual([['final', null]]);
  });
});
