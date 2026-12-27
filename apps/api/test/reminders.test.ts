import { and, eq, like, sql } from 'drizzle-orm';
import { afterAll, beforeAll, expect, it } from 'vitest';
import {
  applications,
  attendanceRecords,
  attendanceSessions,
  deadlineExtensions,
  emailDeliveries,
  events,
  eventSettings,
  eventStages,
  notifications,
  trainings,
  trainingStaff,
  users,
} from '../src/db/schema/index.js';
import { RemindersService } from '../src/modules/communication/reminders.service.js';
import { createTestApp, type TestApp } from './support/app.js';
import { applicant, applicationBase, createCampus, draftBody, openEvent } from './support/applicants.js';
import { createGame, createParticipant, createTeam, gamePath, setJam, setDeadlineIn } from './support/jam.js';
import { assignAll, scoreAndSubmit, setupJury } from './support/jury.js';

let t: TestApp;
let reminders: RemindersService;
beforeAll(async () => {
  t = await createTestApp();
  reminders = t.app.get(RemindersService);
});
afterAll(() => t.close());

/** Etkinlikteki hatırlatma bildirimleri ve e-postaları: kime gitti? */
async function sent(eventId: string, kind: string) {
  const notified = await t.db
    .select({ userId: notifications.userId, body: notifications.body, link: notifications.link })
    .from(notifications)
    .where(and(eq(notifications.eventId, eventId), like(notifications.dedupeKey, `reminder:${kind}:%`)));
  const mailed = await t.db
    .select({ userId: emailDeliveries.userId, data: emailDeliveries.data })
    .from(emailDeliveries)
    .where(and(eq(emailDeliveries.eventId, eventId), like(emailDeliveries.dedupeKey, `reminder:${kind}:%`)));
  return { notified, mailed };
}
const ids = (rows: { userId: string | null }[]) => rows.map(({ userId }) => userId).sort();

it('son gün taslağı duran adaya bir kez e-posta gider; gönderilmiş başvuruya ve kapalı hesaba gitmez', async () => {
  const campus = await createCampus(t);
  const event = await openEvent(t);
  const [waiting, sentAlready, disabled] = [await applicant(t), await applicant(t), await applicant(t)];
  for (const { client } of [waiting, sentAlready, disabled]) {
    expect((await client.patch(applicationBase(event.id), draftBody(campus))).status).toBe(200);
  }
  await t.db
    .update(applications)
    .set({ status: 'withdrawn' })
    .where(eq(applications.applicantId, sentAlready.user.id));
  await t.db.update(users).set({ status: 'disabled' }).where(eq(users.id, disabled.user.id));

  await reminders.tick();
  expect((await sent(event.id, 'application')).mailed).toEqual([]);

  const endsIn = (interval: string) =>
    t.db
      .update(eventStages)
      .set({ endsAt: sql`now() + ${interval}::interval` })
      .where(eq(eventStages.eventId, event.id));
  await endsIn('20 hours');
  await reminders.tick();
  await reminders.tick();
  const first = await sent(event.id, 'application');
  expect(ids(first.mailed)).toEqual([waiting.user.id]);
  expect(first.mailed[0]!.data.url).toBe(`http://localhost:3000/basvuru/${event.id}`);
  // Başvuru oturumu panele giremez: göremeyeceği bir bildirim oluşturulmaz.
  expect(first.notified).toEqual([]);

  // Tarih değişince yeni tarih için bir kez daha hatırlatılır.
  await endsIn('22 hours');
  await reminders.tick();
  expect((await sent(event.id, 'application')).mailed).toHaveLength(2);
});

it('yaklaşan eğitim etkin katılımcıya ve eğitimin görevlisine hatırlatılır', async () => {
  const event = await t.createEvent({ status: 'published' });
  const attendee = await createParticipant(t, event.id);
  const instructor = await t.createUser();
  const at = (interval: string) => sql`now() + ${interval}::interval`;
  const [soon] = await t.db
    .insert(trainings)
    .values([
      {
        eventId: event.id,
        title: 'Oyun döngüsü',
        location: 'Lab 2',
        startsAt: at('5 hours'),
        endsAt: at('7 hours'),
      },
      { eventId: event.id, title: 'Sonraki hafta', startsAt: at('7 days'), endsAt: at('8 days') },
      {
        eventId: event.id,
        title: 'İptal',
        status: 'cancelled',
        startsAt: at('5 hours'),
        endsAt: at('6 hours'),
      },
    ])
    .returning();
  await t.db
    .insert(trainingStaff)
    .values({ eventId: event.id, trainingId: soon!.id, userId: instructor.id, role: 'instructor' });

  await reminders.tick();
  const { notified, mailed } = await sent(event.id, 'training');
  expect(ids(notified)).toEqual([attendee.user.id, instructor.id].sort());
  expect(ids(mailed)).toEqual(ids(notified));
  expect(notified[0]!.body).toContain('Lab 2');

  const feed = await attendee.client.get(`/api/events/${event.id}/announcements`);
  expect(feed.body.personal).toEqual([
    expect.objectContaining({
      title: 'Yaklaşan eğitim: Oyun döngüsü',
      link: `/panel/${event.id}/egitimler/${soon!.id}`,
      readAt: null,
    }),
  ]);
});

it('devam koşulunun altındaki katılımcı bir gün önce biten her oturum için bir kez uyarılır', async () => {
  const event = await t.createEvent({ status: 'published' });
  await t.db
    .update(eventSettings)
    .set({ attendanceThreshold: 70 })
    .where(eq(eventSettings.eventId, event.id));
  const [missing, present] = [await createParticipant(t, event.id), await createParticipant(t, event.id)];
  const at = (interval: string) => sql`now() + ${interval}::interval`;
  const finishSession = async (attendee: string, startsAt: string, endsAt: string) => {
    const [training] = await t.db
      .insert(trainings)
      .values({
        eventId: event.id,
        title: 'Biten eğitim',
        status: 'completed',
        startsAt: at(startsAt),
        endsAt: at(endsAt),
      })
      .returning();
    const [session] = await t.db
      .insert(attendanceSessions)
      .values({
        eventId: event.id,
        trainingId: training!.id,
        title: 'Oturum',
        startsAt: at(startsAt),
        endsAt: at(endsAt),
      })
      .returning();
    await t.db.insert(attendanceRecords).values({
      eventId: event.id,
      sessionId: session!.id,
      participantId: attendee,
      status: 'present',
      method: 'manual',
      recordedBy: present.user.id,
    });
  };
  await finishSession(present.participantId, '-3 hours', '-1 hour');
  await reminders.tick();
  // Yoklama henüz girilmemiş olabilir.
  expect((await sent(event.id, 'attendance')).notified).toEqual([]);

  await finishSession(present.participantId, '-27 hours', '-25 hours');
  await reminders.tick();
  await reminders.tick();
  const first = await sent(event.id, 'attendance');
  expect(ids(first.notified)).toEqual([missing.user.id]);
  expect(ids(first.mailed)).toEqual([missing.user.id]);
  expect(first.notified[0]).toMatchObject({ link: `/panel/${event.id}/devam` });

  await finishSession(present.participantId, '-30 hours', '-28 hours');
  await reminders.tick();
  expect(ids((await sent(event.id, 'attendance')).notified)).toEqual([missing.user.id, missing.user.id]);
});

it('teslim hatırlatması takımın kendi son tarihine bakar; teslimi kesinleşen takıma gitmez', async () => {
  const event = await t.createEvent({ status: 'published' });
  await setJam(t, event.id, 'open');
  await setDeadlineIn(t, event.id, '10 hours');
  const [waiting, extended, done] = [
    await createTeam(t, event.id),
    await createTeam(t, event.id),
    await createTeam(t, event.id),
  ];
  const organizer = await t.createUser();
  await t.db.insert(deadlineExtensions).values({
    eventId: event.id,
    teamId: extended.teamId,
    newDeadline: sql`now() + interval '3 days'`,
    reason: 'Elektrik kesintisi',
    createdBy: organizer.id,
  });
  const client = done.members[0]!.client;
  await createGame(client, event.id);
  const link = { downloadUrl: 'https://ornek.test/oyun.zip', notes: 'İlk sürüm' };
  const version = await client.post(`${gamePath(event.id)}/versions/link`, link);
  expect(version.status).toBe(201);
  expect((await client.post(`${gamePath(event.id)}/versions/${version.body.id}/final`)).status).toBe(200);

  await reminders.tick();
  const { notified, mailed } = await sent(event.id, 'submission');
  expect(ids(notified)).toEqual(waiting.members.map(({ user }) => user.id).sort());
  expect(ids(mailed)).toEqual(ids(notified));
});

it('sonuç günü yaklaşınca yalnızca puanı eksik jüri üyesi uyarılır; yayında olmayan etkinlik atlanır', async () => {
  const world = await setupJury(t, { jurors: 2, games: 1 });
  await assignAll(world.organizer, world.base);
  const [finished, missing] = world.jurors;
  await scoreAndSubmit(finished!, world.base, world.set!, world.games[0]!.title, 1);
  await t.db
    .update(eventSettings)
    .set({ juryResultsAt: sql`now() + interval '6 hours'` })
    .where(eq(eventSettings.eventId, world.event.id));

  await t.db.update(events).set({ status: 'archived' }).where(eq(events.id, world.event.id));
  await reminders.tick();
  expect((await sent(world.event.id, 'evaluation')).notified).toEqual([]);

  await t.db.update(events).set({ status: 'published' }).where(eq(events.id, world.event.id));
  await reminders.tick();
  const { notified } = await sent(world.event.id, 'evaluation');
  expect(ids(notified)).toEqual([missing!.id]);
  expect(notified[0]!.link).toBe(`/panel/${world.event.id}/degerlendirme`);
});
