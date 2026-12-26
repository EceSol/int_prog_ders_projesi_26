import { and, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, expect, it } from 'vitest';
import {
  applications,
  auditLogs,
  emailDeliveries,
  events,
  files,
  oneTimeTokens,
  sessions,
} from '../src/db/schema/index.js';
import { FileStorage } from '../src/modules/files/file-storage.js';
import { RetentionService } from '../src/modules/retention/retention.service.js';
import { createTestApp, type TestApp } from './support/app.js';
import {
  applicant,
  applicationOf,
  createCampus,
  openEvent,
  submitApplication,
} from './support/applicants.js';

let t: TestApp;
let retention: RetentionService;
beforeAll(async () => {
  t = await createTestApp();
  retention = t.app.get(RetentionService);
});
afterAll(() => t.close());

const purges = (eventId: string) =>
  t.db
    .select({ details: auditLogs.details })
    .from(auditLogs)
    .where(and(eq(auditLogs.eventId, eventId), eq(auditLogs.action, 'retention.purged')));

it('süresi dolan arşivde kişisel ayrıntı silinir, kimlik ve sonuç kalır; süresi dolmayana dokunulmaz', async () => {
  const campus = await createCampus(t);
  const setup = async (archivedAgo: string | null) => {
    const event = await openEvent(t);
    const me = await submitApplication(t, campus, event.id);
    await t.db
      .update(applications)
      .set({ motivation: 'Oyun yapmak' })
      .where(eq(applications.eventId, event.id));
    await t.db
      .update(emailDeliveries)
      .set({ status: 'accepted', createdAt: sql`now() - interval '2 years'` })
      .where(eq(emailDeliveries.eventId, event.id));
    if (archivedAgo)
      await t.db
        .update(events)
        .set({ status: 'archived', archivedAt: sql`now() - ${archivedAgo}::interval` })
        .where(eq(events.id, event.id));
    const application = (await applicationOf(t, event.id, me.user.id))!;
    const [file] = await t.db.select().from(files).where(eq(files.id, application.transcriptFileId!));
    return { eventId: event.id, me, application, file: file! };
  };
  const old = await setup('366 days');
  const recent = await setup('364 days');
  const live = await setup(null);
  const storage = t.app.get(FileStorage);

  await retention.tick();
  await retention.tick();

  const after = (await applicationOf(t, old.eventId, old.me.user.id))!;
  expect(after).toMatchObject({ phone: '', motivation: null, technologies: [], extraAnswers: {} });
  expect(after).toMatchObject({
    fullName: old.application.fullName,
    studentNo: old.application.studentNo,
    status: old.application.status,
  });
  expect(await storage.exists(old.file.storageKey)).toBe(false);
  const mails = (eventId: string) =>
    t.db.select().from(emailDeliveries).where(eq(emailDeliveries.eventId, eventId));
  expect(await mails(old.eventId)).toEqual([]);
  // İkinci çalıştırma silecek bir şey bulmaz ve yeni kayıt yazmaz.
  expect(await purges(old.eventId)).toEqual([{ details: { transcripts: 1, applications: 1, emails: 1 } }]);

  for (const kept of [recent, live]) {
    expect(await applicationOf(t, kept.eventId, kept.me.user.id)).toEqual(kept.application);
    expect(await storage.exists(kept.file.storageKey)).toBe(true);
    expect(await mails(kept.eventId)).toHaveLength(1);
    expect(await purges(kept.eventId)).toEqual([]);
  }
});

it('süresi dolmuş oturum ve eski tek kullanımlık bağlantı silinir, geçerli olan kalır', async () => {
  const user = await t.createUser();
  const at = (interval: string) => sql`now() + ${interval}::interval`;
  await t.db.insert(sessions).values([
    { userId: user.id, token: 'eski-oturum', expiresAt: at('-1 hour') },
    { userId: user.id, token: 'acik-oturum', expiresAt: at('1 hour') },
  ]);
  await t.db.insert(oneTimeTokens).values([
    { userId: user.id, purpose: 'password_reset', tokenHash: 'eski', expiresAt: at('-31 days') },
    { userId: user.id, purpose: 'password_reset', tokenHash: 'yeni', expiresAt: at('-1 day') },
  ]);
  await retention.tick();
  const open = await t.db.select().from(sessions).where(eq(sessions.userId, user.id));
  expect(open.map(({ token }) => token)).toEqual(['acik-oturum']);
  const tokens = await t.db.select().from(oneTimeTokens).where(eq(oneTimeTokens.userId, user.id));
  expect(tokens.map(({ tokenHash }) => tokenHash)).toEqual(['yeni']);
});
