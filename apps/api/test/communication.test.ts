import { eq } from 'drizzle-orm';
import { beforeAll, afterAll, it, expect } from 'vitest';
import {
  announcements,
  attendanceRecords,
  attendanceSessions,
  awardCategories,
  awards,
  emailDeliveries,
  eventRoles,
  eventSettings,
  notifications,
  teamMembers,
  trainings,
} from '../src/db/schema/index.js';
import { AnnouncementsService } from '../src/modules/communication/announcements.service.js';
import { MailProcessor } from '../src/modules/mail/mail.processor.js';
import { createTestApp, type TestApp } from './support/app.js';
import { createGame } from './support/jury.js';
import { TrainingWorld, HOUR } from './support/training.js';

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());

async function setup() {
  const world = new TrainingWorld(t);
  const { id } = await world.event();
  const manager = (await world.member(id, 'organizer')).client;
  const juror = await world.member(id, 'jury', 'İpek Çağrı Şen');
  const path = '/api/events/' + id;
  return {
    world,
    id,
    manager,
    juror,
    feed: path + '/announcements',
    docs: path + '/certificates',
    publicFeed: '/api/public/events/e-' + id + '/announcements',
  };
}
const notice = {
  title: 'Salon değişti',
  body: 'Yeni toplantı salonu <script> örneği',
  targetRoles: ['jury'],
  sendEmail: true,
};
const template = { title: 'Jüri Üyeliği', body: 'Katkıları için teşekkür ederiz.', kind: 'jury' };
const mine = '/api/certificates/mine';

it('yalnızca hedef roller görür, çoklu rol tek alıcıdır, okunma kişiseldir', async () => {
  const w = await setup();
  const other = await w.world.member(w.id, 'assistant');
  await t.grant(w.juror.id, w.id, 'instructor');
  expect((await w.juror.client.post(w.feed, notice)).status).toBe(403);
  expect((await w.manager.post(w.feed, { ...notice, targetRoles: [] })).status).toBe(400);
  expect((await w.manager.post(w.feed, { ...notice, targetRoles: ['jury', 'instructor'] })).status).toBe(201);
  expect((await t.client().get(w.publicFeed)).body).toEqual([]);
  expect((await other.client.get(w.feed)).body.items).toHaveLength(0);
  const response = await w.juror.client.get(w.feed);
  expect(response.body.items).toHaveLength(1);
  const { notificationId, readAt } = response.body.items[0];
  expect(readAt).toBeNull();
  const read = `${w.feed}/notifications/${notificationId}/read`;
  expect((await other.client.post(read)).status).toBe(404);
  expect((await w.juror.client.post(read)).status).toBe(204);
  const after = async () => (await w.juror.client.get(w.feed)).body.items[0].readAt;
  const time = await after();
  expect(time).toBeTruthy();
  await w.juror.client.post(read);
  expect(await after()).toBe(time);
  const deliveries = await t.db.select().from(emailDeliveries).where(eq(emailDeliveries.eventId, w.id));
  expect(deliveries).toHaveLength(1);
  await t.app.get(MailProcessor).process({ deliveryId: deliveries[0]!.id }, { isLast: true });
  expect(t.mail.sent.at(-1)?.text).toContain(notice.body);
});

it('planlı duyuru zamanı gelmeden gizli kalır, iki dağıtım tek bildirim oluşturur ve rol kaybı e-postayı durdurur', async () => {
  const w = await setup();
  const input = { ...notice, isPublic: true, publishAt: new Date(Date.now() + HOUR).toISOString() };
  const result = await w.manager.post(w.feed, input);
  expect(result.status).toBe(201);
  const service = t.app.get(AnnouncementsService);
  await service.tick();
  expect((await w.juror.client.get(w.feed)).body.items).toEqual([]);
  expect((await t.client().get(w.publicFeed)).body).toEqual([]);
  await t.db
    .update(announcements)
    .set({ publishAt: new Date(Date.now() - 1000) })
    .where(eq(announcements.id, result.body.id));
  await Promise.all([service.tick(), service.tick()]);
  expect(await t.db.select().from(notifications).where(eq(notifications.eventId, w.id))).toHaveLength(1);
  expect((await t.client().get(w.publicFeed)).body).toEqual([
    { title: notice.title, body: notice.body, publishAt: expect.any(String) },
  ]);
  await t.db.delete(eventRoles).where(eq(eventRoles.userId, w.juror.id));
  const [mail] = await t.db.select().from(emailDeliveries).where(eq(emailDeliveries.eventId, w.id));
  const count = t.mail.sent.length;
  await t.app.get(MailProcessor).process({ deliveryId: mail!.id }, { isLast: true });
  expect(t.mail.sent).toHaveLength(count);
  expect((await w.manager.delete(w.feed + '/' + result.body.id)).status).toBe(404);
  const next = await w.manager.post(w.feed, input);
  expect((await w.manager.delete(w.feed + '/' + next.body.id)).status).toBe(204);
});

it('kabul testi 22: iptal edilen belge geçersizdir, geçmişten silinmez ve yeniden üretilmez', async () => {
  const w = await setup();
  expect((await w.juror.client.post(w.docs + '/templates', template)).status).toBe(403);
  const result = await w.manager.post(w.docs + '/templates', template);
  expect(result.status).toBe(201);
  const url = w.docs + '/templates/' + result.body.id + '/issue';
  const calls = await Promise.all([w.manager.post(url), w.manager.post(url)]);
  expect(calls.map((c) => c.body.issued).sort()).toEqual([0, 1]);
  const [doc] = (await w.juror.client.get(mine)).body;
  expect(doc).toMatchObject({ holderName: 'İpek Çağrı Şen', version: 1, status: 'valid' });
  const verify = '/api/certificates/verify/' + doc.serialNo;
  const info = await t.client().get(verify);
  expect(info.body).toMatchObject({ status: 'valid', initials: 'İ. Ç. Ş.' });
  expect(info.body).not.toHaveProperty('holderName');
  const pdf = `/api/certificates/${doc.id}/pdf`;
  expect((await w.manager.get(pdf)).status).toBe(404);
  const file = await w.juror.client.get(pdf);
  expect(file.bytes.subarray(0, 5).toString()).toBe('%PDF-');
  expect(file.headers.get('cache-control')).toContain('no-store');
  const revoke = `${w.docs}/${doc.id}/revoke`;
  expect((await w.manager.post(revoke, { reason: '' })).status).toBe(400);
  expect((await w.manager.post(revoke, { reason: 'Yanlış kayıt' })).status).toBe(204);
  const invalid = await t.client().get(verify);
  expect(invalid.body.status).toBe('revoked');
  expect(JSON.stringify(invalid.body)).not.toContain('Yanlış kayıt');
  expect((await w.juror.client.get(pdf)).status).toBe(404);
  const newer = await w.manager.post(w.docs + '/templates', { ...template, title: 'İkinci sürüm' });
  expect((await w.manager.post(w.docs + '/templates/' + newer.body.id + '/issue')).body.issued).toBe(0);
  expect((await w.juror.client.get(mine)).body).toMatchObject([{ version: 1, status: 'revoked' }]);
});

it('katılım belgesinde bitmiş yoklama, etkin üyelik ve devam eşiği uygulanır', async () => {
  const w = await setup();
  const person = await w.world.participant(w.id);
  await w.world.participant(w.id);
  await w.world.participant(w.id, { status: 'left' });
  const result = await w.manager.post(w.docs + '/templates', {
    ...template,
    kind: 'participant',
    minAttendance: 70,
  });
  const url = w.docs + '/templates/' + result.body.id + '/issue';
  expect((await w.manager.post(url)).body.issued).toBe(0);
  const times = {
    eventId: w.id,
    title: 'Oyun',
    startsAt: new Date(Date.now() - 2 * HOUR),
    endsAt: new Date(Date.now() - HOUR),
  };
  const [training] = await t.db.insert(trainings).values(times).returning();
  const [session] = await t.db
    .insert(attendanceSessions)
    .values({ ...times, trainingId: training!.id })
    .returning();
  await t.db.insert(attendanceRecords).values({
    eventId: w.id,
    participantId: person.participantId,
    sessionId: session!.id,
    status: 'present',
    method: 'manual',
    recordedBy: w.juror.id,
  });
  expect((await w.manager.post(url)).body.issued).toBe(1);
  expect((await person.client.get(mine)).body[0].kind).toBe('participant');
});

it('ödül belgeleri açıklamadan önce oluşmaz ve kazanan takıma aittir', async () => {
  const w = await setup();
  const game = await createGame(t, w.id);
  const person = await w.world.participant(w.id);
  await t.db.insert(teamMembers).values({
    eventId: w.id,
    teamId: game.teamId,
    participantId: person.participantId,
    category: 'programmer',
  });
  const [category] = await t.db
    .insert(awardCategories)
    .values({ eventId: w.id, kind: 'jury', name: 'Özgünlük' })
    .returning();
  await t.db
    .insert(awards)
    .values({ eventId: w.id, categoryId: category!.id, gameId: game.id, createdBy: w.juror.id });
  const result = await w.manager.post(w.docs + '/templates', { ...template, kind: 'award' });
  const issue = w.docs + '/templates/' + result.body.id + '/issue';
  expect((await w.manager.post(issue)).status).toBe(409);
  await t.db
    .update(eventSettings)
    .set({ juryResultsAt: new Date(Date.now() - 1000) })
    .where(eq(eventSettings.eventId, w.id));
  expect((await w.manager.post(issue)).body.issued).toBe(1);
  expect((await person.client.get(mine)).body[0]).toMatchObject({
    kind: 'award',
    category: 'Özgünlük',
    rank: 1,
  });
  expect((await w.juror.client.get(mine)).body).toHaveLength(0);
});
