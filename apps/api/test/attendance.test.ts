import { and, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  attendanceChanges,
  attendanceRecords,
  attendanceSessions,
  auditLogs,
  events,
  eventSettings,
  participants,
  trainings,
} from '../src/db/schema/index.js';
import { QrTokenService } from '../src/modules/attendance/qr-token.service.js';
import { createTestApp, type TestApp, type TestClient, waitForBlockedQueries } from './support/app.js';
import { HOUR, MINUTE, TrainingWorld } from './support/training.js';

let t: TestApp;
let world: TrainingWorld;
beforeAll(async () => {
  t = await createTestApp();
  world = new TrainingWorld(t);
});
afterAll(() => t.close());

const iso = (offsetMs: number) => new Date(Date.now() + offsetMs).toISOString();
const ROTATION = 120; // Testte pencere uzun tutulur: pencere sınırına denk gelme olasılığı ihmal edilir.

/** Etkinlik, organizatör, eğitmen (eğitimin ekibinde), başka eğitmen (değil) ve iki katılımcı; bir eğitim ve bir oturum. */
async function seed(session: { startsAt?: string; endsAt?: string; lateAfterMinutes?: number } = {}) {
  const event = await world.event();
  const organizer = await world.member(event.id, 'organizer');
  const instructor = await world.member(event.id, 'instructor', 'Eğitmen Ali');
  const other = await world.member(event.id, 'instructor', 'Eğitmen Veli');
  const ece = await world.participant(event.id, { name: 'Katılımcı Ece' });
  const deniz = await world.participant(event.id, { name: 'Katılımcı Deniz' });
  const trainingId = (
    await organizer.client.post(`/api/events/${event.id}/trainings`, {
      title: 'Unity temelleri',
      startsAt: iso(-HOUR),
      endsAt: iso(HOUR),
    })
  ).body.id as string;
  await organizer.client.post(`/api/events/${event.id}/trainings/${trainingId}/staff`, {
    userId: instructor.id,
    role: 'instructor',
  });
  const created = await instructor.client.post(`/api/events/${event.id}/trainings/${trainingId}/sessions`, {
    title: 'Sabah oturumu',
    startsAt: session.startsAt ?? iso(-MINUTE),
    endsAt: session.endsAt ?? iso(HOUR),
    lateAfterMinutes: session.lateAfterMinutes ?? 10,
    qrRotationSeconds: ROTATION,
  });
  expect(created.status).toBe(201);
  const sessionId = created.body.id as string;
  const base = `/api/events/${event.id}/attendance/sessions/${sessionId}`;
  return { event, organizer, instructor, other, ece, deniz, trainingId, sessionId, base };
}
type Seed = Awaited<ReturnType<typeof seed>>;

const qr = () => t.app.get(QrTokenService);
async function dbNowMs() {
  const { rows } = await t.db.execute<{ now: string }>(sql`select clock_timestamp() as now`);
  return new Date(rows[0]!.now).getTime();
}
/** Tarafsız yolla: QR'ı açar ve ekranın gösterdiği jetonu alır. */
async function openAndGetToken(s: Seed) {
  const opened = await s.instructor.client.post(`${s.base}/qr/open`, { minutes: 15 });
  expect(opened.status).toBe(200);
  const shown = await s.instructor.client.get(`${s.base}/qr`);
  expect(shown.status).toBe(200);
  return shown.body.token as string;
}
const windowNow = async () => qr().windowOf(await dbNowMs(), ROTATION);
const scan = (client: TestClient, token: string) => client.post('/api/attendance/scan', { token });
const records = (sessionId: string) =>
  t.db.select().from(attendanceRecords).where(eq(attendanceRecords.sessionId, sessionId));

describe('kabul testi 08: QR jetonu', () => {
  it('ekranda gösterilen jetonu okutan katılımcının yoklaması alınır; jeton adreste # sonrasındadır', async () => {
    const s = await seed();
    const shown = await (async () => {
      await s.instructor.client.post(`${s.base}/qr/open`, { minutes: 15 });
      return s.instructor.client.get(`${s.base}/qr`);
    })();
    expect(shown.body.url).toBe(`http://localhost:3000/yoklama#${shown.body.token}`);
    expect(shown.body.rotationSeconds).toBe(ROTATION);
    const rotatesIn = new Date(shown.body.rotatesAt).getTime() - new Date(shown.body.now).getTime();
    expect(rotatesIn).toBeGreaterThan(0);
    expect(rotatesIn).toBeLessThanOrEqual(ROTATION * 1000);
    // Aynı pencerede aynı jeton: ekran gereksiz yere değişmez.
    expect((await s.instructor.client.get(`${s.base}/qr`)).body.token).toBe(shown.body.token);

    const result = await scan(s.ece.client, shown.body.token);
    expect([result.status, result.body.status]).toEqual([201, 'present']);
    expect(result.body).toMatchObject({ sessionTitle: 'Sabah oturumu', trainingTitle: 'Unity temelleri' });
    const [record] = await records(s.sessionId);
    expect(record).toMatchObject({ participantId: s.ece.participantId, method: 'qr', status: 'present' });
  });

  it('bir önceki pencerenin jetonu hâlâ geçer; ondan eskisi ve gelecekteki reddedilir', async () => {
    const s = await seed();
    await openAndGetToken(s);
    const now = await windowNow();

    const previous = await scan(s.ece.client, qr().issue(s.event.id, s.sessionId, now - 1));
    expect(previous.status).toBe(201);
    const stale = await scan(s.deniz.client, qr().issue(s.event.id, s.sessionId, now - 2));
    expect([stale.status, stale.body.error.code]).toEqual([409, 'DEADLINE_PASSED']);
    const future = await scan(s.deniz.client, qr().issue(s.event.id, s.sessionId, now + 1));
    expect([future.status, future.body.error.code]).toEqual([409, 'DEADLINE_PASSED']);
    expect(await records(s.sessionId)).toHaveLength(1);
  });

  it('QR açılmamışsa, kapatılmışsa ya da açık süresi dolmuşsa hiçbir jeton kabul edilmez', async () => {
    const s = await seed();
    const token = qr().issue(s.event.id, s.sessionId, await windowNow());
    const never = await scan(s.ece.client, token);
    expect([never.status, never.body.error.code]).toEqual([409, 'INVALID_STATE']);
    expect((await s.instructor.client.get(`${s.base}/qr`)).status).toBe(409);

    await openAndGetToken(s);
    const closed = await s.instructor.client.post(`${s.base}/qr/close`);
    expect(closed.status).toBe(204);
    const afterClose = await scan(s.ece.client, token);
    expect([afterClose.status, afterClose.body.error.code]).toEqual([409, 'INVALID_STATE']);

    await s.instructor.client.post(`${s.base}/qr/open`, { minutes: 5 });
    await t.db
      .update(attendanceSessions)
      .set({ qrOpenUntil: sql`clock_timestamp() - interval '1 second'` })
      .where(eq(attendanceSessions.id, s.sessionId));
    const expired = await scan(s.ece.client, token);
    expect([expired.status, expired.body.error.code]).toEqual([409, 'INVALID_STATE']);
    expect(await records(s.sessionId)).toHaveLength(0);
  });

  it('sahte imza, bozuk biçim ve başka oturumun jetonu reddedilir', async () => {
    const s = await seed();
    const second = await s.instructor.client.post(
      `/api/events/${s.event.id}/trainings/${s.trainingId}/sessions`,
      { title: 'Öğleden sonra', startsAt: iso(-MINUTE), endsAt: iso(HOUR), qrRotationSeconds: ROTATION },
    );
    const token = await openAndGetToken(s);
    const parts = token.split('.');

    const forged = [
      [...parts.slice(0, 4), parts[4]!.replace(/^./, (first) => (first === 'A' ? 'B' : 'A'))].join('.'), // imza bozuk
      [...parts.slice(0, 4), qr().issue(s.event.id, s.sessionId, 5).split('.')[4]].join('.'), // başka pencerenin imzası
      [parts[0], parts[1], second.body.id, parts[3], parts[4]].join('.'), // başka oturumun kimliği, eski imza
      [parts[0], (await world.event()).id, parts[2], parts[3], parts[4]].join('.'), // başka etkinliğin kimliği
      token.replace(/^v1/, 'v2'),
      'merhaba',
      '',
    ];
    for (const bad of forged) {
      const response = await s.ece.client.post('/api/attendance/scan', { token: bad });
      expect(response.status, bad).toBe(400);
      expect(response.body.error.code, bad).toMatch(/^(TOKEN_INVALID|VALIDATION_FAILED)$/);
    }
    expect(await records(s.sessionId)).toHaveLength(0);
    expect(await records(second.body.id)).toHaveLength(0);
  });

  it('başka etkinliğin oturumunun jetonu bu etkinliğin katılımcısına yoklama yazmaz', async () => {
    const mine = await seed();
    const foreign = await seed();
    const foreignToken = await openAndGetToken(foreign);
    // Ece yalnızca kendi etkinliğinin katılımcısı: jeton doğru imzalı olsa da yoklama yazılmaz.
    const response = await scan(mine.ece.client, foreignToken);
    expect([response.status, response.body.error.code]).toEqual([403, 'FORBIDDEN']);
    expect(await records(foreign.sessionId)).toHaveLength(0);
    expect(await records(mine.sessionId)).toHaveLength(0);
  });

  it('arşivlenen etkinlikte ve iptal edilen eğitimde okutma kabul edilmez', async () => {
    const s = await seed();
    const token = await openAndGetToken(s);
    await t.db.update(trainings).set({ status: 'cancelled' }).where(eq(trainings.id, s.trainingId));
    expect((await scan(s.ece.client, token)).status).toBe(409);
    await t.db.update(trainings).set({ status: 'planned' }).where(eq(trainings.id, s.trainingId));
    await t.db.update(events).set({ status: 'archived' }).where(eq(events.id, s.event.id));
    const archived = await scan(s.ece.client, token);
    expect([archived.status, archived.body.error.code]).toEqual([409, 'INVALID_STATE']);
    expect(await records(s.sessionId)).toHaveLength(0);
  });
});

describe('kabul testi 09: mükerrer yoklama', () => {
  it('aynı kişi ikinci kez okutursa tek kayıt kalır, ikincisi anlaşılır hata alır', async () => {
    const s = await seed();
    const token = await openAndGetToken(s);
    expect((await scan(s.ece.client, token)).status).toBe(201);
    const second = await scan(s.ece.client, token);
    expect([second.status, second.body.error.code]).toEqual([409, 'CONFLICT']);
    expect(second.body.error.message).toContain('zaten');
    expect(await records(s.sessionId)).toHaveLength(1);
  });

  it('aynı anda gelen iki okutmadan yalnızca biri yazılır', async () => {
    const s = await seed();
    const token = await openAndGetToken(s);
    // Oturum satırı kilitli tutulur; iki okutma da kilitte birikir, kilit bırakılınca aynı anda ilerler.
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    let locked!: () => void;
    const ready = new Promise<void>((resolve) => (locked = resolve));
    const holder = t.db.transaction(async (tx) => {
      await tx.select().from(attendanceSessions).where(eq(attendanceSessions.id, s.sessionId)).for('update');
      locked();
      await gate;
    });
    await ready;
    const first = scan(s.ece.client, token);
    const second = scan(s.ece.client, token);
    await waitForBlockedQueries(t.db, 2);
    release();
    await holder;
    const results = await Promise.all([first, second]);
    expect(results.map((result) => result.status).sort()).toEqual([201, 409]);
    expect(await records(s.sessionId)).toHaveLength(1);
  });

  it('katılımcı olmayan, ayrılmış ya da rolü başka olan kişi yoklama veremez', async () => {
    const s = await seed();
    const token = await openAndGetToken(s);
    const stranger = await t.signIn(await t.createUser());
    const left = await world.participant(s.event.id, { status: 'left' });
    for (const client of [stranger, left.client, s.instructor.client, s.organizer.client]) {
      const response = await scan(client, token);
      expect([response.status, response.body.error.code]).toEqual([403, 'FORBIDDEN']);
    }
    // Oturumsuz istek zaten girişe yönlenir.
    expect((await t.client().post('/api/attendance/scan', { token })).status).toBe(401);
    expect(await records(s.sessionId)).toHaveLength(0);
  });
});

describe('geç kalma kuralı', () => {
  it('başlangıçtan sonra geç kalma payı geçtiyse "geç", geçmediyse "geldi" yazılır', async () => {
    const onTime = await seed({ startsAt: iso(-5 * MINUTE), lateAfterMinutes: 10 });
    const late = await seed({ startsAt: iso(-30 * MINUTE), lateAfterMinutes: 10 });
    const early = await seed({ startsAt: iso(30 * MINUTE), endsAt: iso(2 * HOUR), lateAfterMinutes: 10 });
    for (const [s, expected] of [
      [onTime, 'present'],
      [late, 'late'],
      [early, 'present'],
    ] as const) {
      const response = await scan(s.ece.client, await openAndGetToken(s));
      expect([response.status, response.body.status]).toEqual([201, expected]);
    }
    // Pay sıfırsa başlangıçtan sonraki ilk saniyeden itibaren geç sayılır.
    const strict = await seed({ startsAt: iso(-MINUTE), lateAfterMinutes: 0 });
    expect((await scan(strict.ece.client, await openAndGetToken(strict))).body.status).toBe('late');
  });
});

describe('yetki', () => {
  it('QR yalnızca organizatör ve eğitimin ekibi tarafından açılır, kapatılır, gösterilir', async () => {
    const s = await seed();
    const jury = await world.member(s.event.id, 'jury');
    const foreignEvent = await world.event();
    const outsider = await world.member(foreignEvent.id, 'organizer');
    for (const who of [s.ece, s.other, jury, outsider]) {
      expect((await who.client.post(`${s.base}/qr/open`, { minutes: 10 })).status).toBe(403);
      expect((await who.client.post(`${s.base}/qr/close`)).status).toBe(403);
      expect((await who.client.get(`${s.base}/qr`)).status).toBe(403);
      expect((await who.client.get(s.base)).status).toBe(403);
    }
    // Organizatör de açabilir; başka etkinliğin yolundan oturum bulunamaz.
    expect((await s.organizer.client.post(`${s.base}/qr/open`, { minutes: 10 })).status).toBe(200);
    expect(
      (await outsider.client.get(`/api/events/${foreignEvent.id}/attendance/sessions/${s.sessionId}`)).status,
    ).toBe(404);
    expect((await s.instructor.client.post(`${s.base}/qr/open`, { minutes: 0 })).status).toBe(400);
    expect((await s.instructor.client.post(`${s.base}/qr/open`, { minutes: 1000 })).status).toBe(400);
    const audit = await t.db.select().from(auditLogs).where(eq(auditLogs.entityId, s.sessionId));
    expect(audit.map((entry) => entry.action)).toContain('attendance.qr_opened');
  });
});

describe('elle yoklama', () => {
  const mark = (s: Seed, participantId: string, status: string, reason?: string) =>
    s.instructor.client.post(`${s.base}/records`, { participantId, status, ...(reason ? { reason } : {}) });

  it('ilk kayıt gerekçesiz olur; var olan kaydı değiştirmek gerekçe ister, geçmişe ve denetime yazılır', async () => {
    const s = await seed();
    const first = await mark(s, s.ece.participantId, 'absent');
    expect([first.status, first.body.changed]).toEqual([200, false]);

    const noReason = await mark(s, s.ece.participantId, 'present');
    expect([noReason.status, noReason.body.error.code]).toEqual([400, 'VALIDATION_FAILED']);
    expect(Object.keys(noReason.body.error.fields)).toContain('reason');
    const short = await mark(s, s.ece.participantId, 'present', 'abc');
    expect(short.status).toBe(400);
    expect((await records(s.sessionId))[0]!.status).toBe('absent');
    expect(await t.db.select().from(attendanceChanges)).toHaveLength(0);

    const changed = await mark(s, s.ece.participantId, 'excused', 'Sağlık raporu getirdi');
    expect([changed.status, changed.body.changed]).toEqual([200, true]);
    const same = await mark(s, s.ece.participantId, 'excused', 'Aynı durum yine');
    expect([same.status, same.body.error.code]).toEqual([409, 'INVALID_STATE']);

    const [record] = await records(s.sessionId);
    expect(record).toMatchObject({ status: 'excused', method: 'manual' });
    const history = await t.db
      .select()
      .from(attendanceChanges)
      .where(eq(attendanceChanges.recordId, record!.id));
    expect(history).toMatchObject([
      {
        fromStatus: 'absent',
        toStatus: 'excused',
        reason: 'Sağlık raporu getirdi',
        changedBy: s.instructor.id,
      },
    ]);
    const audit = await t.db.select().from(auditLogs).where(eq(auditLogs.entityId, record!.id));
    expect(audit.map((entry) => entry.action).sort()).toEqual(['attendance.changed', 'attendance.marked']);
    expect(audit.find((entry) => entry.action === 'attendance.changed')?.reason).toBe(
      'Sağlık raporu getirdi',
    );

    // Değişiklik geçmişi oturum ekranında görünür.
    const detail = await s.instructor.client.get(s.base);
    const row = detail.body.roster.find(
      (item: { participantId: string }) => item.participantId === s.ece.participantId,
    );
    expect(row.record.status).toBe('excused');
    expect(row.changes).toMatchObject([
      {
        fromStatus: 'absent',
        toStatus: 'excused',
        reason: 'Sağlık raporu getirdi',
        changedBy: 'Eğitmen Ali',
      },
    ]);
    expect(
      detail.body.roster.find(
        (item: { participantId: string }) => item.participantId === s.deniz.participantId,
      ).record,
    ).toBeNull();
  });

  it('QR ile alınmış kaydı da gerekçeyle değiştirmek mümkündür', async () => {
    const s = await seed();
    await scan(s.ece.client, await openAndGetToken(s));
    expect((await mark(s, s.ece.participantId, 'late')).status).toBe(400);
    expect((await mark(s, s.ece.participantId, 'late', 'Derse 15 dk geç girdi')).body.changed).toBe(true);
    expect(await records(s.sessionId)).toHaveLength(1);
  });

  it('katılımcı, başka eğitimin eğitmeni ve başka etkinliğin kişisi elle yoklama alamaz', async () => {
    const s = await seed();
    const foreignEvent = await world.event();
    const foreignParticipant = await world.participant(foreignEvent.id);
    for (const who of [s.ece, s.other]) {
      const response = await who.client.post(`${s.base}/records`, {
        participantId: s.deniz.participantId,
        status: 'present',
      });
      expect(response.status).toBe(403);
    }
    const crossEvent = await s.organizer.client.post(`${s.base}/records`, {
      participantId: foreignParticipant.participantId,
      status: 'present',
    });
    expect(crossEvent.status).toBe(404);
    expect(await records(s.sessionId)).toHaveLength(0);
    // Ayrılmış kişiye yeni kayıt açılmaz.
    const left = await world.participant(s.event.id, { status: 'left' });
    const response = await s.organizer.client.post(`${s.base}/records`, {
      participantId: left.participantId,
      status: 'present',
    });
    expect([response.status, response.body.error.code]).toEqual([409, 'INVALID_STATE']);
  });
});

describe('devam oranı', () => {
  /** Bitmiş dört oturum: ayrı birer eğitim olması gerekmez, aynı eğitimin dört oturumu yeter. */
  async function finishedSessions(s: Seed, count: number) {
    const ids: string[] = [];
    for (let index = 0; index < count; index++) {
      const [row] = await t.db
        .insert(attendanceSessions)
        .values({
          eventId: s.event.id,
          trainingId: s.trainingId,
          title: `Geçmiş oturum ${index + 1}`,
          startsAt: new Date(Date.now() - (10 - index) * HOUR),
          endsAt: new Date(Date.now() - (9 - index) * HOUR),
        })
        .returning();
      ids.push(row!.id);
    }
    return ids;
  }
  const put = (
    s: Seed,
    sessionId: string,
    participantId: string,
    status: 'present' | 'late' | 'excused' | 'absent',
  ) =>
    t.db.insert(attendanceRecords).values({
      eventId: s.event.id,
      sessionId,
      participantId,
      status,
      method: 'manual',
      recordedBy: s.organizer.id,
    });

  it('payda = bitmiş oturumlar − mazeretliler; geldi 1, geç ayardaki yüzde, mazeretsiz ve kayıtsız 0', async () => {
    const s = await seed(); // Bu oturum bitmemiş: oran hesabına girmez.
    const [one, two, three, four] = await finishedSessions(s, 4);
    // Ece: geldi, geç, mazeretli, kayıt yok → payda 3, puan 1 + 0,5 = 1,5 → %50
    await put(s, one!, s.ece.participantId, 'present');
    await put(s, two!, s.ece.participantId, 'late');
    await put(s, three!, s.ece.participantId, 'excused');
    // Deniz: dördü de geldi, biri mazeretsiz → %75 (eşik %70'in üstünde)
    await put(s, one!, s.deniz.participantId, 'present');
    await put(s, two!, s.deniz.participantId, 'present');
    await put(s, three!, s.deniz.participantId, 'present');
    await put(s, four!, s.deniz.participantId, 'absent');

    const summary = await s.organizer.client.get(`/api/events/${s.event.id}/attendance/summary`);
    expect(summary.status).toBe(200);
    expect(summary.body).toMatchObject({
      threshold: 70,
      lateCountsAsPercent: 50,
      finishedSessions: 4,
      belowCount: 1,
    });
    const [first, second] = summary.body.items;
    expect(first).toMatchObject({
      name: 'Katılımcı Ece',
      rate: 50,
      denominator: 3,
      present: 1,
      late: 1,
      excused: 1,
      missing: 1,
      below: true,
    });
    expect(second).toMatchObject({
      name: 'Katılımcı Deniz',
      rate: 75,
      denominator: 4,
      absent: 1,
      below: false,
    });

    const mine = await s.ece.client.get(`/api/events/${s.event.id}/attendance/me`);
    expect(mine.body).toMatchObject({ rate: 50, threshold: 70, below: true });
    expect(mine.body.sessions.map((row: { status: string | null }) => row.status)).toEqual([
      'present',
      'late',
      'excused',
      null,
    ]);
  });

  it('ayarlar değişince hesap değişir; iptal edilen eğitimin oturumu sayılmaz; eşik altı listesi yalnızca organizatöre', async () => {
    const s = await seed();
    const [one, two] = await finishedSessions(s, 2);
    await put(s, one!, s.ece.participantId, 'late');
    await put(s, two!, s.ece.participantId, 'excused');
    await t.db
      .update(eventSettings)
      .set({ lateCountsAsPercent: 80, excusedLeavesDenominator: false, attendanceThreshold: 60 })
      .where(eq(eventSettings.eventId, s.event.id));
    // Mazeretli paydada kalır (ayar kapalı): (0 + 80) ÷ 2 = %40
    const mine = (await s.ece.client.get(`/api/events/${s.event.id}/attendance/me`)).body;
    expect(mine).toMatchObject({ rate: 40, denominator: 2, threshold: 60, below: true });

    await t.db.update(trainings).set({ status: 'cancelled' }).where(eq(trainings.id, s.trainingId));
    const afterCancel = (await s.ece.client.get(`/api/events/${s.event.id}/attendance/me`)).body;
    expect(afterCancel).toMatchObject({ rate: null, denominator: 0, below: false, sessions: [] });

    expect((await s.ece.client.get(`/api/events/${s.event.id}/attendance/summary`)).status).toBe(403);
    expect((await s.instructor.client.get(`/api/events/${s.event.id}/attendance/summary`)).status).toBe(403);
    expect((await s.organizer.client.get(`/api/events/${s.event.id}/attendance/me`)).status).toBe(403);
  });

  it('ayrılan katılımcı oran listesinde yer almaz', async () => {
    const s = await seed();
    const [one] = await finishedSessions(s, 1);
    await put(s, one!, s.deniz.participantId, 'absent');
    await t.db
      .update(participants)
      .set({ status: 'left' })
      .where(and(eq(participants.id, s.deniz.participantId)));
    const summary = (await s.organizer.client.get(`/api/events/${s.event.id}/attendance/summary`)).body;
    expect(summary.items.map((item: { name: string }) => item.name)).toEqual(['Katılımcı Ece']);
  });
});
