import { and, count, eq, sql } from 'drizzle-orm';
import { performance } from 'node:perf_hooks';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { applications, applicationStatusHistory, gameVersions } from '../../src/db/schema/index.js';
import { createTestApp, type TestApp, type TestClient } from '../support/app.js';
import {
  applicant,
  applicationBase,
  type Campus,
  createCampus,
  draftBody,
  openEvent,
  organizer,
  PDF,
  scan,
} from '../support/applicants.js';
import { createGame, createTeam, gamePath, setJam } from '../support/jam.js';

/**
 * Gerçek HTTP sunucusu ve gerçek PostgreSQL ile ölçüm. İstemci aynı bilgisayarda çalışır: sayılar ağ süresini
 * içermez ve bilgisayardan bilgisayara değişir. Sınırlar geniş tutulur; amaç belirgin yavaşlamayı yakalamaktır.
 */
const APPLICATIONS = 5000;
const READERS = 20;
const READ_MS = 4000;
const SIMULTANEOUS_APPLICANTS = 60;
const SIMULTANEOUS_TEAMS = 20;

let t: TestApp;
let campus: Campus;
let eventId: string;
let slug: string;
let staff: TestClient;
const report: Record<string, string | number>[] = [];

beforeAll(async () => {
  t = await createTestApp();
  campus = await createCampus(t);
  ({ id: eventId } = await openEvent(t));
  slug = `e-${eventId}`;
  ({ client: staff } = await organizer(t, eventId));
  await fillApplications();
});
afterAll(async () => {
  console.table(report);
  await t.close();
});

/** Başvurular tek sorguyla eklenir; dosya satırlarının diskte karşılığı yoktur, bu ölçüm onları açmaz. */
async function fillApplications() {
  await t.db.execute(sql`
    with people as (
      insert into users (id, email, name, status)
      select gen_random_uuid(), 'yuk-' || n || '@ogr.ornek.test', 'Aday ' || n, 'pending'
      from generate_series(1, ${APPLICATIONS}::int) n
      returning id, email, name
    ), transcripts as (
      insert into files (id, event_id, owner_id, purpose, area, status, original_name, storage_key, mime_type, size_bytes, sha256, received_at)
      select gen_random_uuid(), ${eventId}, id, 'transcript', 'private', 'clean', 'transkript.pdf', 'yuk/' || id, 'application/pdf', 1, repeat('0', 64), now()
      from people
      returning id, owner_id
    )
    insert into applications (id, event_id, applicant_id, status, category, full_name, student_no, phone, email,
      faculty_id, department_id, class_year, gpa, transcript_file_id, consent_version, consent_at, submitted_at)
    select gen_random_uuid(), ${eventId}, p.id, 'submitted',
      case when random() < 0.6 then 'programmer' else 'designer' end,
      p.name, 'YUK' || replace(p.id::text, '-', ''), '05550000000', p.email,
      ${campus.facultyId}, ${campus.departmentId}, 1 + floor(random() * 4)::int, round((2 + random() * 2)::numeric, 2),
      f.id, 'yuk', now(), now()
    from people p join transcripts f on f.owner_id = p.id`);
  await t.db.execute(sql`analyze`);
}

function summarize(name: string, times: number[], elapsedMs: number) {
  const sorted = times.toSorted((a, b) => a - b);
  const at = (ratio: number) => Math.round(sorted[Math.ceil(sorted.length * ratio) - 1]!);
  const row = {
    Senaryo: name,
    İstek: times.length,
    'İstek/sn': Math.round((times.length / elapsedMs) * 1000),
    'p50 (ms)': at(0.5),
    'p95 (ms)': at(0.95),
    'En uzun (ms)': at(1),
  };
  report.push(row);
  return row;
}

/** READERS kadar istemci, süre dolana kadar art arda ister. Hız sınırı kapatılmaz; her istek ayrı ziyaretçi IP'sidir. */
async function readFor(name: string, client: TestClient, path: string) {
  const times: number[] = [];
  const start = performance.now();
  let sent = 0;
  await Promise.all(
    Array.from({ length: READERS }, async () => {
      while (performance.now() - start < READ_MS) {
        const visitor = t.client();
        visitor.cookie = client.cookie;
        sent += 1;
        visitor.ip = `10.${(sent >> 16) & 255}.${(sent >> 8) & 255}.${sent & 255}`;
        const began = performance.now();
        const response = await visitor.get(path);
        times.push(performance.now() - began);
        expect(response.status).toBe(200);
      }
    }),
  );
  return summarize(name, times, performance.now() - start);
}

/** İstekler aynı anda başlar; her birinin süresi ayrı ölçülür. */
async function burst(name: string, requests: (() => Promise<{ status: number }>)[]) {
  const times: number[] = [];
  const start = performance.now();
  const statuses = await Promise.all(
    requests.map(async (request) => {
      const began = performance.now();
      const { status } = await request();
      times.push(performance.now() - began);
      return status;
    }),
  );
  return { statuses, ...summarize(name, times, performance.now() - start) };
}

it(`${APPLICATIONS} başvuruluk etkinlikte okuma hızlı kalır`, async () => {
  const list = `/api/events/${eventId}/applications?pageSize=50`;
  const results = [
    await readFor('Etkinlik sayfası (herkese açık)', t.client(), `/api/public/events/${slug}`),
    await readFor('Başvuru listesi, ilk sayfa', staff, `${list}&page=1`),
    await readFor('Başvuru listesi, son sayfa', staff, `${list}&page=${APPLICATIONS / 50}`),
    await readFor('Başvuru listesinde ad arama', staff, `${list}&search=Aday%20499`),
  ];
  for (const result of results) expect(result['p95 (ms)'], result.Senaryo).toBeLessThan(1000);
});

it(`${SIMULTANEOUS_APPLICANTS} aday aynı anda iki kez gönderir; her başvuru bir kez kaydolur`, async () => {
  const { id } = await openEvent(t);
  const base = applicationBase(id);
  const people: TestClient[] = [];
  for (let index = 0; index < SIMULTANEOUS_APPLICANTS; index++) {
    const { client } = await applicant(t);
    expect((await client.patch(base, draftBody(campus))).status).toBe(200);
    const upload = await client.upload(`${base}/transcript`, { name: 'transkript.pdf', content: PDF });
    expect(upload.status).toBe(201);
    await scan(t, upload.body.transcript.id);
    people.push(client);
  }
  const send = (client: TestClient) => () => client.post(`${base}/submit`, { formVersionId: null });
  const result = await burst('Aynı anda başvuru gönderme (çift tıklama)', [
    ...people.map(send),
    ...people.map(send),
  ]);
  expect(result.statuses.filter((status) => status >= 500)).toEqual([]);

  const [saved] = await t.db
    .select({ total: count() })
    .from(applications)
    .where(and(eq(applications.eventId, id), eq(applications.status, 'submitted')));
  expect(saved!.total).toBe(SIMULTANEOUS_APPLICANTS);
  const [history] = await t.db
    .select({ total: count() })
    .from(applicationStatusHistory)
    .where(and(eq(applicationStatusHistory.eventId, id), eq(applicationStatusHistory.toStatus, 'submitted')));
  expect(history!.total).toBe(SIMULTANEOUS_APPLICANTS);
  expect(result['p95 (ms)']).toBeLessThan(5000);
});

it(`${SIMULTANEOUS_TEAMS} takımın iki üyesi aynı anda teslim eder; sürüm numarası çakışmaz`, async () => {
  const { id } = await openEvent(t);
  await setJam(t, id, 'open');
  const members: TestClient[] = [];
  for (let index = 0; index < SIMULTANEOUS_TEAMS; index++) {
    const team = await createTeam(t, id);
    await createGame(team.members[0]!.client, id, { title: `Oyun ${index}` });
    members.push(...team.members.map(({ client }) => client));
  }
  const link = { downloadUrl: 'https://ornek.test/oyun.zip', notes: 'İlk sürüm' };
  const result = await burst(
    'Aynı anda oyun teslimi',
    members.map((client) => () => client.post(`${gamePath(id)}/versions/link`, link)),
  );
  expect(result.statuses.every((status) => status === 201)).toBe(true);
  const versions = await t.db
    .select({ gameId: gameVersions.gameId, version: gameVersions.version })
    .from(gameVersions)
    .where(eq(gameVersions.eventId, id));
  expect(versions).toHaveLength(SIMULTANEOUS_TEAMS * 2);
  expect(new Set(versions.map(({ gameId, version }) => `${gameId}-${version}`)).size).toBe(versions.length);
  expect(result['p95 (ms)']).toBeLessThan(5000);
});
