import type { EventReport } from '@gamejam/shared';
import { and, eq } from 'drizzle-orm';
import { inflateSync } from 'node:zlib';
import { Client } from 'pg';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import {
  applications,
  attendanceRecords,
  attendanceSessions,
  auditLogs,
  awardCategories,
  awards,
  departments,
  earningAdjustments,
  earnings,
  eventSettings,
  faculties,
  gameVersions,
  juryEvaluations,
  trainings,
  trainingStaff,
} from '../src/db/schema/index.js';
import { createTestApp, type TestApp, type TestClient } from './support/app.js';
import { createGame, createJurySet } from './support/jury.js';
import { createApplication } from './support/selection-fixtures.js';
import { HOUR, TrainingWorld } from './support/training.js';

let t: TestApp;
let world: TrainingWorld;

beforeAll(async () => {
  t = await createTestApp();
  world = new TrainingWorld(t);
});
afterAll(() => t.close());

const FORMULA = ' =1+1';
const now = Date.now();
const relative = (hours: number) => new Date(now + hours * HOUR);

async function seed() {
  const event = await t.createEvent({ year: 2026, status: 'archived', name: 'İğne, Çığ ve Şölen' });
  const past = await t.createEvent({ year: 2025 });
  const older = await t.createEvent({ year: 2024 });
  const [manager, instructor, assistant, juror] = await Promise.all([
    world.member(event.id, 'organizer'),
    world.member(event.id, 'instructor'),
    world.member(event.id, 'assistant'),
    world.member(event.id, 'jury'),
  ]);
  const first = await world.participant(event.id, { name: 'Gizli Katılımcı' });
  const other = await world.participant(event.id);
  const rejected = await createApplication(t, event.id, {
    category: 'designer',
    status: 'rejected',
    classYear: 0,
  });
  const draft = await createApplication(t, event.id, { category: 'designer', status: 'draft' });
  const [faculty] = await t.db.insert(faculties).values({ name: FORMULA }).returning();
  const [department] = await t.db
    .insert(departments)
    .values({ name: 'Görsel İletişim', facultyId: faculty!.id })
    .returning();
  await t.db
    .update(applications)
    .set({ facultyId: faculty!.id, departmentId: department!.id })
    .where(eq(applications.id, rejected.id));
  await t.db
    .update(applications)
    .set({ facultyId: faculty!.id, departmentId: department!.id, submittedAt: null })
    .where(eq(applications.id, draft.id));
  const [application] = await t.db
    .select({ studentNo: applications.studentNo })
    .from(applications)
    .where(eq(applications.applicantId, first.id));
  await createApplication(t, past.id, { status: 'rejected', studentNo: application!.studentNo! });
  await createApplication(t, older.id, { status: 'rejected', studentNo: rejected.studentNo });

  await t.db
    .update(eventSettings)
    .set({
      attendanceThreshold: 75,
      lateCountsAsPercent: 50,
      excusedLeavesDenominator: true,
      juryResultsAt: relative(24),
    })
    .where(eq(eventSettings.eventId, event.id));
  const [completed, planned, cancelled] = await t.db
    .insert(trainings)
    .values([
      {
        eventId: event.id,
        title: 'Oyun tasarımı',
        startsAt: relative(-4),
        endsAt: relative(-2.5),
        status: 'completed',
      },
      { eventId: event.id, title: 'Çizim', startsAt: relative(2), endsAt: relative(3), status: 'planned' },
      {
        eventId: event.id,
        title: 'İptal eğitim',
        startsAt: relative(-5),
        endsAt: relative(-4),
        status: 'cancelled',
      },
    ])
    .returning();
  const [firstSession, secondSession] = await t.db
    .insert(attendanceSessions)
    .values([
      {
        eventId: event.id,
        trainingId: completed!.id,
        title: 'İlk oturum',
        startsAt: relative(-4),
        endsAt: relative(-3.5),
      },
      {
        eventId: event.id,
        trainingId: completed!.id,
        title: 'İkinci oturum',
        startsAt: relative(-3.5),
        endsAt: relative(-3),
      },
      {
        eventId: event.id,
        trainingId: planned!.id,
        title: 'Gelecek oturum',
        startsAt: relative(2),
        endsAt: relative(2.5),
      },
      {
        eventId: event.id,
        trainingId: cancelled!.id,
        title: 'İptal oturum',
        startsAt: relative(-5),
        endsAt: relative(-4.5),
      },
    ])
    .returning();
  const marks = [
    { sessionId: firstSession!.id, participantId: first.participantId, status: 'present' },
    { sessionId: secondSession!.id, participantId: first.participantId, status: 'excused' },
    { sessionId: firstSession!.id, participantId: other.participantId, status: 'late' },
  ] as const;
  await t.db.insert(attendanceRecords).values(
    marks.map((row) => ({
      ...row,
      eventId: event.id,
      method: 'manual' as const,
      recordedBy: manager.id,
    })),
  );

  const [approvedStaff, paidStaff, pendingStaff] = await t.db
    .insert(trainingStaff)
    .values([
      { eventId: event.id, trainingId: completed!.id, userId: instructor.id, role: 'instructor' },
      { eventId: event.id, trainingId: completed!.id, userId: assistant.id, role: 'assistant' },
      { eventId: event.id, trainingId: planned!.id, userId: instructor.id, role: 'instructor' },
    ])
    .returning();
  const bill = {
    eventId: event.id,
    plannedMinutes: 90,
    actualMinutes: 60,
    approvedMinutes: 60,
    hourlyRateKurus: 10_000,
    amountKurus: 10_000,
    approvedAt: relative(-1),
    approvedBy: manager.id,
  };
  const [approved, paid] = await t.db
    .insert(earnings)
    .values([
      { ...bill, trainingStaffId: approvedStaff!.id, userId: instructor.id, status: 'approved' },
      {
        ...bill,
        trainingStaffId: paidStaff!.id,
        userId: assistant.id,
        status: 'paid',
        paidAt: relative(-0.5),
      },
      { eventId: event.id, trainingStaffId: pendingStaff!.id, userId: instructor.id, plannedMinutes: 60 },
    ])
    .returning();
  await t.db.insert(earningAdjustments).values(
    [
      { earningId: approved!.id, newMinutes: 90, deltaKurus: 5_000 },
      { earningId: paid!.id, newMinutes: 30, deltaKurus: -5_000 },
    ].map((row) => ({
      ...row,
      eventId: event.id,
      previousMinutes: 60,
      reason: 'Süre farkı',
      createdBy: manager.id,
    })),
  );

  const published = await createGame(t, event.id, { status: 'published' });
  await t.db.update(gameVersions).set({ isPublished: true }).where(eq(gameVersions.id, published.versionId));
  const final = await createGame(t, event.id);
  await createGame(t, event.id, { final: false });
  const unsubmitted = await createGame(t, event.id, { final: false });
  await t.db.delete(gameVersions).where(eq(gameVersions.id, unsubmitted.versionId));
  const set = await createJurySet(t, event.id);
  await t.db.insert(juryEvaluations).values([
    {
      eventId: event.id,
      criteriaSetId: set.id,
      jurorId: juror.id,
      gameVersionId: published.versionId,
      status: 'submitted',
      submittedAt: relative(-0.5),
    },
    { eventId: event.id, criteriaSetId: set.id, jurorId: juror.id, gameVersionId: final.versionId },
  ]);
  const [category] = await t.db
    .insert(awardCategories)
    .values({ eventId: event.id, name: 'En iyi oyun' })
    .returning();
  await t.db
    .insert(awards)
    .values({ eventId: event.id, categoryId: category!.id, gameId: published.id, createdBy: manager.id });
  const admin = await t.signIn(await t.createUser({ isAdmin: true }));
  return {
    event,
    manager,
    instructor,
    assistant,
    juror,
    participant: first,
    faculty: faculty!,
    admin,
    base: `/api/events/${event.id}`,
  };
}

let data: Awaited<ReturnType<typeof seed>>;
beforeAll(async () => {
  data = await seed();
});

it('etkinlik raporunu ve dışa aktarmayı organizatör ve yöneticiye, karşılaştırmayı yalnızca yöneticiye açar', async () => {
  const { event, manager, instructor, assistant, juror, participant, admin, base } = data;
  const anotherEvent = await t.createEvent({ year: 2029 });
  const stranger = await world.member(anotherEvent.id, 'organizer');
  for (const { client } of [stranger, instructor, assistant, juror, participant]) {
    for (const suffix of ['/reports', '/reports.csv', '/reports.pdf'])
      expect((await client.get(base + suffix)).status).toBe(403);
    expect((await client.get('/api/admin/reports')).status).toBe(403);
  }
  expect((await manager.client.get('/api/admin/reports')).status).toBe(403);
  expect((await manager.client.get(base + '/reports')).status).toBe(200);
  expect((await admin.get(base + '/reports')).body.event.id).toBe(event.id);
  expect((await admin.get('/api/admin/reports')).status).toBe(200);
});

it('arşiv raporu veritabanından hesaplanır ve hakediş toplamı defterle eşleşir', async () => {
  const { manager, participant, base } = data;
  const response = await manager.client.get(base + '/reports');
  expect(response.status).toBe(200);
  const report: EventReport = response.body;
  expect(report.applications).toMatchObject({
    total: 3,
    drafts: 1,
    accepted: 2,
    rejected: 1,
    reapplicants: 1,
    byStatus: { confirmed: 2, rejected: 1 },
    byCategory: { programmer: 2, designer: 1 },
    byFaculty: expect.arrayContaining([
      { label: FORMULA, count: 1 },
      { label: expect.stringMatching(/^Fakülte/), count: 2 },
    ]),
    byDepartment: expect.arrayContaining([
      { label: `Görsel İletişim (${FORMULA})`, count: 1 },
      { label: expect.stringMatching(/^Bilgisayar Mühendisliği/), count: 2 },
    ]),
    byClassYear: [
      { year: 0, count: 1 },
      { year: 2, count: 2 },
    ],
  });
  expect(report.training).toEqual({
    plannedMinutes: 150,
    completedMinutes: 90,
    attendanceRate: 50,
    belowThreshold: 1,
  });
  expect(report.earnings).toEqual({
    pendingKurus: 0,
    approvedKurus: 15_000,
    paidKurus: 5_000,
    totalKurus: 20_000,
  });
  expect(report.earnings.totalKurus).toBe((await manager.client.get(base + '/earnings')).body.totalKurus);
  expect(report.competition).toEqual({ teams: 4, submitted: 3, finalized: 2, published: 1 });
  expect(report.jury).toEqual({ expected: 2, completed: 1, results: null });
  const text = JSON.stringify(report);
  expect(text).not.toContain('Gizli Katılımcı');
  expect(text).not.toContain(participant.email);
  expect(text).not.toMatch(/"(studentNo|fullName|email|phone|gpa)"/);
});

it('süzgeçler yalnızca başvuruları etkiler ve iki indirme de denetim kaydına düşer', async () => {
  const { event, manager, faculty, base } = data;
  const all = (await manager.client.get(base + '/reports')).body as EventReport;
  const query = `?category=designer&facultyId=${faculty.id}`;
  const selected = (await manager.client.get(base + '/reports' + query)).body as EventReport;
  expect(selected.applications).toMatchObject({
    total: 1,
    drafts: 1,
    accepted: 0,
    rejected: 1,
    reapplicants: 0,
  });
  expect(selected.training).toEqual(all.training);
  expect(selected.earnings).toEqual(all.earnings);
  expect(selected.competition).toEqual(all.competition);
  expect(selected.jury).toEqual(all.jury);
  expect(
    (await manager.client.get(base + `/reports?category=programmer&facultyId=${faculty.id}`)).body
      .applications.total,
  ).toBe(0);
  expect((await manager.client.get(base + '/reports?category=gecersiz')).status).toBe(400);

  const csv = await manager.client.get(base + '/reports.csv' + query);
  expect(csv.status).toBe(200);
  expect(csv.headers.get('content-type')).toBe('text/csv; charset=utf-8');
  expect(csv.headers.get('content-disposition')).toContain('attachment');
  expect(csv.bytes.subarray(0, 3).toString('hex')).toBe('efbbbf');
  expect(csv.bytes.toString('utf8')).toContain(`Başvuru;Fakülteye göre;'${FORMULA};1;adet\r\n`);
  expect(csv.bytes.toString('utf8')).not.toContain('Programcı;2;adet');
  expect(csv.bytes.toString('utf8')).toContain('Hakediş;;Toplam etkinlik maliyeti;200;TL');
  expect(csv.bytes.toString('utf8')).not.toContain('Açıklanan ödül');

  const pdf = await manager.client.get(base + '/reports.pdf' + query);
  expect(pdf.status).toBe(200);
  expect(pdf.headers.get('content-type')).toBe('application/pdf');
  expect(pdf.headers.get('content-disposition')).toContain('attachment');
  expectReadablePdf(pdf.bytes);

  const logs = await t.db
    .select()
    .from(auditLogs)
    .where(and(eq(auditLogs.eventId, event.id), eq(auditLogs.action, 'report.exported')));
  expect(logs).toHaveLength(2);
  expect(logs.map(({ actorId, details }) => ({ actorId, ...details }))).toEqual(
    expect.arrayContaining([
      { actorId: manager.id, format: 'csv', category: 'designer', facultyId: faculty.id },
      { actorId: manager.id, format: 'pdf', category: 'designer', facultyId: faculty.id },
    ]),
  );
});

it('jüri sonucu açıklama zamanından sonra yalnızca toplu ödül sayısı gelir', async () => {
  const { event, manager, base } = data;
  await t.db
    .update(eventSettings)
    .set({ juryResultsAt: relative(-1) })
    .where(eq(eventSettings.eventId, event.id));
  expect((await manager.client.get(base + '/reports')).body.jury).toEqual({
    expected: 2,
    completed: 1,
    results: { awards: 1 },
  });
});

it('boş etkinlikte sayılar sıfırdır, hesaplanamayan oran boştur', async () => {
  const empty = await t.createEvent({ year: 2030 });
  const response = await data.admin.get(`/api/events/${empty.id}/reports`);
  expect(response.status).toBe(200);
  expect(response.body).toMatchObject({
    applications: { total: 0, drafts: 0, byStatus: {}, byFaculty: [], byDepartment: [], byClassYear: [] },
    training: { plannedMinutes: 0, completedMinutes: 0, attendanceRate: null, belowThreshold: 0 },
    earnings: { pendingKurus: 0, approvedKurus: 0, paidKurus: 0, totalKurus: 0 },
    competition: { teams: 0, submitted: 0, finalized: 0, published: 0 },
    jury: { expected: 0, completed: 0, results: null },
  });
});

it('karşılaştırma yıl ve sayfa boyutunu uygular, sorgu sayısı etkinlik başına artmaz', async () => {
  const { admin, event } = data;
  const before = await readComparison(admin, '/api/admin/reports?year=2026&pageSize=1');
  expect(before.response.body.items).toEqual([
    expect.objectContaining({
      id: event.id,
      year: 2026,
      status: 'archived',
      applications: 3,
      acceptanceRate: 200 / 3,
      participants: 2,
      attendanceRate: 50,
      teams: 4,
      published: 1,
      trainingCostKurus: 20_000,
    }),
  ]);
  expect(before.response.body).toMatchObject({ page: 1, pageSize: 1 });
  const extra = await t.createEvent({ year: 2026, name: 'Yeni etkinlik' });
  await t.createEvent({ year: 2031 });
  const after = await readComparison(admin, '/api/admin/reports?year=2026&pageSize=20');
  expect(after.response.body.total).toBe(before.response.body.total + 1);
  expect(after.response.body.items.map((item: { id: string }) => item.id)).toContain(extra.id);
  expect(after.response.body.items.every((item: { year: number }) => item.year === 2026)).toBe(true);
  const page = await admin.get('/api/admin/reports?year=2026&page=2&pageSize=1');
  expect(page.body).toMatchObject({ page: 2, pageSize: 1, total: after.response.body.total });
  expect(page.body.items).toHaveLength(1);
  expect(page.body.items[0].id).toBe(after.response.body.items[1].id);
  expect(before.queries).toBe(7);
  expect(after.queries).toBe(before.queries);
});

async function readComparison(admin: TestClient, path: string) {
  const query = vi.spyOn(Client.prototype, 'query');
  try {
    const response = await admin.get(path);
    expect(response.status).toBe(200);
    const statements = query.mock.calls.map(([statement]: [unknown, ...unknown[]]) => {
      if (typeof statement === 'string') return statement;
      if (statement && typeof statement === 'object' && 'text' in statement) return String(statement.text);
      return '';
    });
    const start = statements.findIndex((statement) => /^begin .*repeatable read/i.test(statement));
    const end = statements.findIndex((statement, index) => index > start && /^commit/i.test(statement));
    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);
    return { response, queries: statements.slice(start + 1, end).length };
  } finally {
    query.mockRestore();
  }
}

/** Okuyucunun açılışta izlediği çapraz başvuru tablosu, sayfalar ve gömülü yazı tipi. */
function expectReadablePdf(bytes: Buffer) {
  const text = bytes.toString('latin1');
  expect(text).toMatch(/^%PDF-1\./);
  const offset = Number(/startxref\s+(\d+)\s+%%EOF/.exec(text)?.[1]);
  const xref = /^xref\s+0 (\d+)\n([\s\S]+?)trailer\s*<<([\s\S]+?)>>/.exec(text.slice(offset));
  expect(xref).not.toBeNull();
  const entries = xref![2]!.trimEnd().split('\n');
  expect(entries).toHaveLength(Number(xref![1]));
  const object = (id: number) => {
    const start = Number(entries[id]!.slice(0, 10));
    expect(text.slice(start)).toMatch(new RegExp(`^${id} 0 obj\\b`));
    return text.slice(start, text.indexOf('\nendobj', start));
  };
  const root = object(Number(/\/Root (\d+) 0 R/.exec(xref![3]!)?.[1]));
  const pages = object(Number(/\/Pages (\d+) 0 R/.exec(root)?.[1]));
  const pageIds = /\/Kids \[([^\]]+)\]/.exec(pages)?.[1]?.matchAll(/(\d+) 0 R/g);
  const openPages = Array.from(pageIds ?? [], ([, id]) => object(Number(id)));
  expect(openPages.length).toBeGreaterThan(0);
  for (const page of openPages) {
    const stream = object(Number(/\/Contents (\d+) 0 R/.exec(page)?.[1]));
    const start = stream.indexOf('stream\n') + 7;
    const length = Number(/\/Length (\d+)/.exec(stream)?.[1]);
    const content = inflateSync(Buffer.from(stream.slice(start, start + length), 'latin1')).toString(
      'latin1',
    );
    expect(content).toContain('BT');
  }
  expect(text).toContain('DejaVuSans');
  expect(text).toContain('/ToUnicode');
}
