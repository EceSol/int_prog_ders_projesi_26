import { and, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { databaseNow } from '../src/common/time.js';
import { auditLogs, events } from '../src/db/schema/index.js';
import { createTestApp, type TestApp } from './support/app.js';
import { jamPath } from './support/jam.js';

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());

const THEME = { themeTitle: 'Tersine akan şehir', themeDescription: 'Gizli yarışma açıklaması' };
const HOUR = 3_600_000;

async function scenario() {
  const event = await t.createEvent({ status: 'published' });
  const organizer = await t.createUser();
  const participant = await t.createUser();
  await t.grant(organizer.id, event.id, 'organizer');
  await t.grant(participant.id, event.id, 'participant');
  const [org, member] = await Promise.all([t.signIn(organizer), t.signIn(participant)]);
  const jam = jamPath(event.id);
  const now = (await databaseNow(t.db)).getTime();
  const iso = (offset: number) => new Date(now + offset).toISOString();
  return {
    eventId: event.id,
    org,
    member,
    jam,
    theme: `${jam}/theme`,
    schedule: { startsAt: iso(HOUR), submissionDeadline: iso(5 * HOUR) },
    iso,
  };
}

describe('kabul testi 11 · yarışma temasının açıklanması', () => {
  it('içeriği açıklanma anına kadar gizler ve veritabanı saati geldiğinde kendiliğinden gösterir', async () => {
    const s = await scenario();
    expect((await s.org.put(`${s.jam}/schedule`, s.schedule)).status).toBe(200);
    const revealAt = new Date((await databaseNow(t.db)).getTime() + 5000).toISOString();
    const input = { ...THEME, revealAt };
    const saved = await s.org.put(s.theme, input);
    expect(saved.status).toBe(200);
    expect(saved.body).toMatchObject({ ...input, revealed: false });

    const before = await s.member.get(s.theme);
    expect(before.status).toBe(200);
    expect(before.headers.get('cache-control')).toBe('no-store');
    expect(before.body).toEqual({
      now: expect.any(String),
      revealAt,
      revealed: false,
      themeTitle: null,
      themeDescription: null,
    });
    const preview = await s.org.get(s.theme);
    expect(preview.body).toMatchObject(input);

    const overview = await s.member.get(s.jam);
    const publicTheme = await t.client().get(`/api/public/events/e-${s.eventId}/theme`);
    for (const response of [overview, publicTheme]) {
      expect(response.status).toBe(200);
      expect(response.bytes.toString()).not.toContain(THEME.themeTitle);
      expect(response.bytes.toString()).not.toContain(THEME.themeDescription);
    }
    const audit = await t.db
      .select()
      .from(auditLogs)
      .where(and(eq(auditLogs.eventId, s.eventId), eq(auditLogs.action, 'jam.theme_updated')));
    expect(audit).toHaveLength(1);
    expect(audit[0]!.details).toEqual({ revealAt, previousRevealAt: null });
    expect(JSON.stringify(audit)).not.toContain(THEME.themeTitle);
    expect(JSON.stringify(audit)).not.toContain(THEME.themeDescription);

    await t.db.execute(sql`select pg_sleep_until(${revealAt}::timestamptz)`);
    const after = await s.member.get(s.theme);
    expect(after.status).toBe(200);
    expect(after.body).toMatchObject({ ...input, revealed: true });

    const postponed = await s.org.put(s.theme, { ...input, revealAt: s.iso(2 * HOUR) });
    expect(postponed.status).toBe(400);
    expect(postponed.body.error.fields.revealAt).toBeDefined();
    expect((await s.member.get(s.theme)).body).toMatchObject({ ...input, revealed: true });

    const corrected = { ...input, themeDescription: 'Güncellenen yarışma açıklaması' };
    expect((await s.org.put(s.theme, corrected)).status).toBe(200);
    expect((await s.member.get(s.theme)).body).toMatchObject({ ...corrected, revealed: true });
  });

  it('takvim, geçerli tarih ve organizatör yetkisi ister, arşivde yazmayı engeller', async () => {
    const s = await scenario();
    const input = { ...THEME, revealAt: s.iso(HOUR) };
    const outsider = await t.createUser();
    const otherEvent = await t.createEvent({ status: 'published' });
    await t.grant(outsider.id, otherEvent.id, 'organizer');
    await t.grant(outsider.id, s.eventId, 'jury');
    const other = await t.signIn(outsider);
    const anonymous = t.client();
    expect((await anonymous.get(s.theme)).status).toBe(401);
    expect((await anonymous.put(s.theme, input)).status).toBe(401);
    expect((await other.get(s.theme)).status).toBe(403);
    expect((await other.put(s.theme, input)).status).toBe(403);
    expect((await s.member.put(s.theme, input)).status).toBe(403);
    expect((await s.org.put(s.theme, input)).status).toBe(409);
    expect((await s.org.put(`${s.jam}/schedule`, s.schedule)).status).toBe(200);
    expect((await s.member.get(s.theme)).body).toMatchObject({
      revealAt: null,
      revealed: false,
      themeTitle: null,
      themeDescription: null,
    });

    for (const revealAt of ['2026-02-31T12:00', s.iso(-HOUR), s.schedule.submissionDeadline]) {
      const invalid = await s.org.put(s.theme, { ...input, revealAt });
      expect(invalid.status).toBe(400);
      expect(invalid.body.error.fields.revealAt).toBeDefined();
    }
    const empty = await s.org.put(s.theme, { ...input, themeTitle: ' ' });
    expect(empty.status).toBe(400);
    expect(empty.body.error.fields.themeTitle).toBeDefined();
    const nul = await s.org.put(s.theme, { ...input, themeDescription: 'metin\0' });
    expect(nul.status).toBe(400);
    expect(nul.body.error.fields.themeDescription).toBeDefined();

    expect((await s.org.put(s.theme, input)).status).toBe(200);
    await t.db.update(events).set({ status: 'archived' }).where(eq(events.id, s.eventId));
    expect((await s.org.put(s.theme, { ...input, themeTitle: 'Yeni tema' })).status).toBe(409);
    expect((await s.org.get(s.theme)).body).toMatchObject(input);
    expect((await s.member.get(s.theme)).body).toMatchObject({
      revealAt: input.revealAt,
      themeTitle: null,
      themeDescription: null,
    });
  });
});
