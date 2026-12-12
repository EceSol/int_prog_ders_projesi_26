import type { Category } from '@gamejam/shared';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  applications,
  auditLogs,
  categoryQuotas,
  criteriaSets,
  departments,
  emailDeliveries,
  eventRoles,
  events,
  eventSettings,
  faculties,
  files,
  invitations,
  participants,
  selectionEntries,
  selectionLists,
} from '../src/db/schema/index.js';
import { AdmissionService } from '../src/modules/admission/admission.service.js';
import { resultsPublished } from '../src/modules/admission/results.js';
import { MailProcessor } from '../src/modules/mail/mail.processor.js';
import { MailError } from '../src/modules/mail/mail.transport.js';
import { createTestApp, PASSWORD, type TestApp, waitForBlockedQueries } from './support/app.js';

let t: TestApp;
let departmentId: string;
let facultyId: string;
beforeAll(async () => {
  t = await createTestApp();
  const [faculty] = await t.db.insert(faculties).values({ name: 'Mühendislik Fakültesi' }).returning();
  const [department] = await t.db
    .insert(departments)
    .values({ facultyId: faculty!.id, name: 'Bilgisayar Mühendisliği' })
    .returning();
  facultyId = faculty!.id;
  departmentId = department!.id;
});
afterAll(() => t.close());

const admission = () => t.app.get(AdmissionService);
const HOUR = 3_600_000;

interface Seed {
  capacity?: number;
  selected?: number;
  waitlisted?: number;
  rejected?: number;
  settings?: Partial<typeof eventSettings.$inferInsert>;
  /** Kişilerin hesabı: 'pending' parolasız başvuru sahibi, 'active' önceki yıllardan hesabı olan. */
  userStatus?: 'pending' | 'active';
}

/** Kesinleşmiş listesi olan, yayındaki bir etkinlik: asil, yedek ve reddedilen başvurularla. */
async function seed(options: Seed = {}) {
  const category: Category = 'programmer';
  const event = await t.createEvent({ status: 'published' });
  await t.db
    .update(eventSettings)
    .set({ selectionResultsAt: new Date(Date.now() - HOUR), ...options.settings })
    .where(eq(eventSettings.eventId, event.id));
  await t.db.insert(categoryQuotas).values({
    eventId: event.id,
    category,
    capacity: options.capacity ?? 2,
    waitlistCapacity: options.waitlisted ?? 0,
  });
  const organizer = await t.createUser();
  await t.grant(organizer.id, event.id, 'organizer');
  const [set] = await t.db
    .insert(criteriaSets)
    .values({ eventId: event.id, kind: 'selection', version: 1, status: 'active', createdBy: organizer.id })
    .returning();
  const [list] = await t.db
    .insert(selectionLists)
    .values({
      eventId: event.id,
      version: 1,
      status: 'final',
      criteriaSetId: set!.id,
      createdBy: organizer.id,
      finalizedBy: organizer.id,
      finalizedAt: new Date(),
    })
    .returning();

  const people: { userId: string; email: string; applicationId: string; outcome: string }[] = [];
  const outcomes = [
    ...Array<string>(options.selected ?? 2).fill('selected'),
    ...Array<string>(options.waitlisted ?? 0).fill('waitlisted'),
    ...Array<string>(options.rejected ?? 0).fill('rejected'),
  ];
  for (const [index, outcome] of outcomes.entries()) {
    const user = await t.createUser({ status: options.userStatus ?? 'pending' });
    const fileId = randomUUID();
    await t.db.insert(files).values({
      id: fileId,
      eventId: event.id,
      ownerId: user.id,
      purpose: 'transcript',
      area: 'private',
      status: 'clean',
      originalName: 'transkript.pdf',
      storageKey: randomUUID(),
      mimeType: 'application/pdf',
      sizeBytes: 100,
      sha256: '0'.repeat(64),
      receivedAt: new Date(),
    });
    const [application] = await t.db
      .insert(applications)
      .values({
        eventId: event.id,
        applicantId: user.id,
        status: outcome as 'selected',
        category,
        fullName: `Aday ${index + 1}`,
        studentNo: `2026${randomUUID().slice(0, 8)}`,
        phone: '05550000000',
        email: user.email,
        facultyId,
        departmentId,
        classYear: 2,
        gpa: 3,
        transcriptFileId: fileId,
        consentVersion: 'v1',
        consentAt: new Date(),
        studentVerifiedAt: new Date(),
        studentVerifiedBy: organizer.id,
        verifiedFileId: fileId,
        submittedAt: new Date(),
      })
      .returning();
    await t.db.insert(selectionEntries).values({
      eventId: event.id,
      listId: list!.id,
      applicationId: application!.id,
      category,
      outcome: outcome as 'selected',
      rank: index + 1,
      score: 90 - index,
      breakdown: {},
    });
    people.push({ userId: user.id, email: user.email, applicationId: application!.id, outcome });
  }
  return { eventId: event.id, category, organizer, list: list!, people, org: await t.signIn(organizer) };
}

const statusOf = async (applicationId: string) =>
  (await t.db.select().from(applications).where(eq(applications.id, applicationId)))[0]!.status;
const quotaOf = async (eventId: string) =>
  (await t.db.select().from(categoryQuotas).where(eq(categoryQuotas.eventId, eventId)))[0]!;
const invitationOf = async (applicationId: string) =>
  (
    await t.db
      .select()
      .from(invitations)
      .where(and(eq(invitations.applicationId, applicationId), eq(invitations.status, 'pending')))
  )[0];

/** Kuyruktaki e-postaları gönderir (worker'ın yaptığı gibi). Hata veren deneme yeniden kuyruğa döner. */
async function deliverMail(isLast = false) {
  const queued = await t.db
    .select({ id: emailDeliveries.id })
    .from(emailDeliveries)
    .where(eq(emailDeliveries.status, 'queued'));
  for (const { id } of queued) {
    await t.app
      .get(MailProcessor)
      .process({ deliveryId: id }, { isLast })
      .catch(() => undefined);
  }
}

const sentTo = (email: string) => t.mail.sent.filter((mail) => mail.to === email);

describe('sonuç açıklama', () => {
  it('açıklama zamanı gelmeden kimse davet edilmez, sonuç adaya görünmez', async () => {
    const s = await seed({
      selected: 1,
      waitlisted: 1,
      settings: { selectionResultsAt: new Date(Date.now() + HOUR) },
    });
    await admission().tick();
    expect(await resultsPublished(t.db, s.eventId)).toBe(false);
    expect(await statusOf(s.people[0]!.applicationId)).toBe('selected');
    const mails = await t.db.select().from(emailDeliveries).where(eq(emailDeliveries.eventId, s.eventId));
    expect(mails).toHaveLength(0);
  });

  it('zamanı gelince asiller davet edilir, yedek ve reddedilen bilgilendirilir; tekrar çalışınca çoğalmaz', async () => {
    const s = await seed({ selected: 2, waitlisted: 1, rejected: 1, settings: { showWaitlistRank: true } });
    await admission().tick();
    await admission().tick();
    expect(await resultsPublished(t.db, s.eventId)).toBe(true);
    const [first, second, waiting, rejected] = s.people;
    expect(await statusOf(first!.applicationId)).toBe('invited');
    expect(await statusOf(second!.applicationId)).toBe('invited');
    expect(await statusOf(waiting!.applicationId)).toBe('waitlisted');
    expect((await quotaOf(s.eventId)).occupied).toBe(2);

    const mails = await t.db.select().from(emailDeliveries).where(eq(emailDeliveries.eventId, s.eventId));
    expect(mails.map((mail) => mail.templateKey).sort()).toEqual([
      'invitation_activate',
      'invitation_activate',
      'result_rejected',
      'result_waitlisted',
    ]);
    await deliverMail();
    expect(sentTo(waiting!.email)[0]!.text).toContain('(sıran: 1)');
    expect(sentTo(rejected!.email)[0]!.text).not.toContain('puan');
  });

  it('organizatör sonuçları şimdi açıklayabilir; jüri ve başka etkinliğin organizatörü kabul ekranına giremez', async () => {
    const s = await seed({ selected: 1, settings: { selectionResultsAt: null } });
    const other = await seed({ selected: 0 });
    const jury = await t.createUser();
    await t.grant(jury.id, s.eventId, 'jury');
    expect((await (await t.signIn(jury)).get(`/api/events/${s.eventId}/admission`)).status).toBe(403);
    expect((await other.org.get(`/api/events/${s.eventId}/admission`)).status).toBe(403);

    const response = await s.org.post(`/api/events/${s.eventId}/admission/publish`);
    expect([response.status, response.body.invited]).toEqual([200, 1]);
    const overview = await s.org.get(`/api/events/${s.eventId}/admission`);
    expect(overview.body.quotas[0]).toMatchObject({ capacity: 2, occupied: 1, pending: 1 });
    expect(overview.body.invitations[0]).toMatchObject({
      fullName: 'Aday 1',
      status: 'pending',
      sentAt: null,
    });
  });
});

describe('kabul testi 02: kontenjan aşılmaz', () => {
  it('son yere aynı anda iki davet: biri olur, öteki "kontenjan dolu" alır', async () => {
    const s = await seed({
      capacity: 1,
      selected: 0,
      waitlisted: 2,
      settings: { autoInviteWaitlist: false },
    });
    await admission().publish(null, s.eventId, false);
    const [a, b] = s.people;
    const pending = await t.db.transaction(async (tx) => {
      await tx.select().from(categoryQuotas).where(eq(categoryQuotas.eventId, s.eventId)).for('update');
      const requests = [a, b].map((person) =>
        s.org.post(`/api/events/${s.eventId}/admission/applications/${person!.applicationId}/invite`),
      );
      await waitForBlockedQueries(t.db, 2);
      return requests;
    });
    const responses = await Promise.all(pending);
    expect(responses.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(responses.find((r) => r.status === 409)!.body.error.code).toBe('QUOTA_FULL');
    expect((await quotaOf(s.eventId)).occupied).toBe(1);
    const invited = await t.db
      .select()
      .from(applications)
      .where(and(eq(applications.eventId, s.eventId), eq(applications.status, 'invited')));
    expect(invited).toHaveLength(1);
  });

  it('aynı anda açılan iki yer iki farklı yedeğe gider, kimse iki kez davet edilmez', async () => {
    const s = await seed({ capacity: 2, selected: 2, waitlisted: 3, userStatus: 'active' });
    await admission().publish(null, s.eventId, false);
    const [first, second, w1, w2, w3] = s.people;
    const clients = [await t.signIn(first!), await t.signIn(second!)];
    const ids = [
      (await invitationOf(first!.applicationId))!.id,
      (await invitationOf(second!.applicationId))!.id,
    ];

    const pending = await t.db.transaction(async (tx) => {
      await tx.select().from(categoryQuotas).where(eq(categoryQuotas.eventId, s.eventId)).for('update');
      const requests = clients.map((client, i) => client.post(`/api/invitations/${ids[i]}/decline`));
      await waitForBlockedQueries(t.db, 2);
      return requests;
    });
    expect((await Promise.all(pending)).map((r) => r.status)).toEqual([200, 200]);
    expect(await statusOf(w1!.applicationId)).toBe('invited');
    expect(await statusOf(w2!.applicationId)).toBe('invited');
    expect(await statusOf(w3!.applicationId)).toBe('waitlisted');
    expect((await quotaOf(s.eventId)).occupied).toBe(2);
    const all = await t.db.select().from(invitations).where(eq(invitations.eventId, s.eventId));
    expect(new Set(all.map((row) => row.applicationId)).size).toBe(all.length);
  });

  it('veritabanı da kapasiteyi aşan sayacı kabul etmez', async () => {
    const s = await seed({ capacity: 1, selected: 0 });
    await expect(
      t.db.update(categoryQuotas).set({ occupied: 2 }).where(eq(categoryQuotas.eventId, s.eventId)),
    ).rejects.toThrow();
  });
});

describe('kabul testi 04 ve 05: e-posta hatası ve tek kullanımlık bağlantı', () => {
  it('e-posta gidemezse davet korunur, süre başlamaz; yeniden denemede gidince süre o an başlar', async () => {
    const s = await seed({ selected: 1 });
    await admission().publish(null, s.eventId, false);
    const person = s.people[0]!;

    t.mail.failure = new MailError('temporary', 'SMTP ECONNREFUSED');
    try {
      await deliverMail();
    } finally {
      t.mail.failure = undefined;
    }
    const waiting = (await invitationOf(person.applicationId))!;
    expect(waiting).toMatchObject({ status: 'pending', sentAt: null, expiresAt: null });
    expect(await statusOf(person.applicationId)).toBe('invited');
    expect((await quotaOf(s.eventId)).occupied).toBe(1); // Yer e-posta beklerken de ayrılı.

    await deliverMail();
    const started = (await invitationOf(person.applicationId))!;
    expect(started.sentAt).not.toBeNull();
    expect(started.expiresAt!.getTime() - started.sentAt!.getTime()).toBe(72 * HOUR);
  });

  it('aktivasyon bağlantısı bir kez çalışır; parola belirlenip daveti kabul edince katılımcı rolü gelir', async () => {
    const s = await seed({ selected: 1 });
    await admission().publish(null, s.eventId, false);
    await deliverMail();
    const person = s.people[0]!;
    const mail = sentTo(person.email).find((m) => m.text.includes('/hesap/etkinlestir#'))!;
    const token = /#([\w-]+)/.exec(mail.text)![1]!;
    const activate = () => t.client().post('/api/account/activate', { token, password: PASSWORD });
    expect((await activate()).status).toBe(204);
    expect((await activate()).status).toBe(400);

    const client = await t.signIn(person);
    expect((await client.get(`/api/events/${s.eventId}`)).status).toBe(403); // Davet, rol vermez.
    const invitation = (await invitationOf(person.applicationId))!;
    const detail = await client.get(`/api/invitations/${invitation.id}`);
    expect(detail.body).toMatchObject({ status: 'pending', needsActivation: false, signedInFully: true });

    const noRules = await client.post(`/api/invitations/${invitation.id}/accept`, { acceptRules: false });
    expect(noRules.status).toBe(400);
    const accepted = await client.post(`/api/invitations/${invitation.id}/accept`, { acceptRules: true });
    expect(accepted.status).toBe(200);
    expect(await statusOf(person.applicationId)).toBe('confirmed');
    const panel = await client.get(`/api/events/${s.eventId}`);
    expect(panel.body.roles).toContain('participant');
    expect(
      (await client.post(`/api/invitations/${invitation.id}/accept`, { acceptRules: true })).status,
    ).toBe(409);
  });

  it('başkasının davetini kimse göremez ve yanıtlayamaz', async () => {
    const s = await seed({ selected: 1, userStatus: 'active' });
    await admission().publish(null, s.eventId, false);
    const invitation = (await invitationOf(s.people[0]!.applicationId))!;
    const stranger = await t.signIn(await t.createUser());
    expect((await stranger.get(`/api/invitations/${invitation.id}`)).status).toBe(404);
    expect((await stranger.post(`/api/invitations/${invitation.id}/decline`)).status).toBe(404);
    expect(
      (await stranger.post(`/api/invitations/${invitation.id}/accept`, { acceptRules: true })).status,
    ).toBe(404);
  });
});

describe('süre dolumu, yedek kesimi ve ayrılma', () => {
  it('süresi geçen davet kabul edilmez; zamanlı iş kapatır, yeri sıradaki yedeğe verir', async () => {
    const s = await seed({ capacity: 1, selected: 1, waitlisted: 1, userStatus: 'active' });
    await admission().publish(null, s.eventId, false);
    await deliverMail();
    const [person, waiting] = s.people;
    const invitation = (await invitationOf(person!.applicationId))!;
    await t.db
      .update(invitations)
      .set({ expiresAt: sql`now() - interval '1 second'` })
      .where(eq(invitations.id, invitation.id));

    const client = await t.signIn(person!);
    const late = await client.post(`/api/invitations/${invitation.id}/accept`, { acceptRules: true });
    expect([late.status, late.body.error.code]).toEqual([409, 'DEADLINE_PASSED']);
    expect((await client.get(`/api/invitations/${invitation.id}`)).body.status).toBe('expired');

    await admission().tick();
    expect(await statusOf(person!.applicationId)).toBe('expired');
    expect(await statusOf(waiting!.applicationId)).toBe('invited');
    expect((await quotaOf(s.eventId)).occupied).toBe(1);
    const audit = await t.db.select().from(auditLogs).where(eq(auditLogs.entityId, invitation.id));
    expect(audit.map((row) => row.action)).toContain('invitation.expired');
  });

  it('yedek kesim tarihinden sonra yer açılsa da yedek davet edilmez; kalan yedekler "kontenjan doldu" olur', async () => {
    const s = await seed({ capacity: 1, selected: 1, waitlisted: 1, userStatus: 'active' });
    await admission().publish(null, s.eventId, false);
    await t.db
      .update(eventSettings)
      .set({
        lastWaitlistInviteAt: new Date(Date.now() - 60_000),
        lastResponseAt: new Date(Date.now() + 48 * HOUR),
      })
      .where(eq(eventSettings.eventId, s.eventId));
    const [person, waiting] = s.people;
    const invitation = (await invitationOf(person!.applicationId))!;
    expect((await (await t.signIn(person!)).post(`/api/invitations/${invitation.id}/decline`)).status).toBe(
      200,
    );
    expect(await statusOf(waiting!.applicationId)).toBe('waitlisted');
    expect((await quotaOf(s.eventId)).occupied).toBe(0);

    await admission().tick();
    expect(await statusOf(waiting!.applicationId)).toBe('quota_filled');
    const mails = await t.db
      .select()
      .from(emailDeliveries)
      .where(and(eq(emailDeliveries.eventId, s.eventId), eq(emailDeliveries.templateKey, 'waitlist_closed')));
    expect(mails).toHaveLength(1);
  });

  it('otomatik yedek daveti kapalıysa organizatör sıradakini elle davet eder', async () => {
    const s = await seed({
      capacity: 1,
      selected: 0,
      waitlisted: 2,
      settings: { autoInviteWaitlist: false },
    });
    await admission().publish(null, s.eventId, false);
    expect(await statusOf(s.people[0]!.applicationId)).toBe('waitlisted');
    const response = await s.org.post(`/api/events/${s.eventId}/admission/invite-next`, {
      category: 'programmer',
    });
    expect(response.status).toBe(201);
    expect(await statusOf(s.people[0]!.applicationId)).toBe('invited');
    const full = await s.org.post(`/api/events/${s.eventId}/admission/invite-next`, {
      category: 'programmer',
    });
    expect(full.body.error.code).toBe('QUOTA_FULL');
  });

  it('katılımcı ayrılınca rolü anında düşer, yeri yedeğe geçer', async () => {
    const s = await seed({ capacity: 1, selected: 1, waitlisted: 1, userStatus: 'active' });
    await admission().publish(null, s.eventId, false);
    const [person, waiting] = s.people;
    const client = await t.signIn(person!);
    const invitation = (await invitationOf(person!.applicationId))!;
    await client.post(`/api/invitations/${invitation.id}/accept`, { acceptRules: true });
    expect((await client.get(`/api/events/${s.eventId}`)).status).toBe(200);

    expect((await client.post(`/api/events/${s.eventId}/participation/leave`, { reason: '' })).status).toBe(
      200,
    );
    expect((await client.get(`/api/events/${s.eventId}`)).status).toBe(403);
    expect(await statusOf(person!.applicationId)).toBe('left');
    expect(await statusOf(waiting!.applicationId)).toBe('invited');
    const roles = await t.db
      .select()
      .from(eventRoles)
      .where(and(eq(eventRoles.eventId, s.eventId), eq(eventRoles.userId, person!.userId)));
    expect(roles).toHaveLength(0);
    // Davet "kabul edildi" kalır; sayfa güncel katılım durumunu gösterebilsin diye o da döner.
    const detail = await client.get(`/api/invitations/${invitation.id}`);
    expect(detail.body).toMatchObject({ status: 'accepted', participantStatus: 'left' });
  });

  it('organizatör katılımı ancak gerekçeyle iptal eder', async () => {
    const s = await seed({ capacity: 1, selected: 1, userStatus: 'active' });
    await admission().publish(null, s.eventId, false);
    const person = s.people[0]!;
    const invitation = (await invitationOf(person.applicationId))!;
    await (await t.signIn(person)).post(`/api/invitations/${invitation.id}/accept`, { acceptRules: true });
    const [participant] = await t.db.select().from(participants).where(eq(participants.eventId, s.eventId));
    const path = `/api/events/${s.eventId}/admission/participants/${participant!.id}/cancel`;
    expect((await s.org.post(path, { reason: '' })).status).toBe(400);
    expect((await s.org.post(path, { reason: 'Kurallara aykırı davranış' })).status).toBe(200);
    expect(await statusOf(person.applicationId)).toBe('cancelled');
    expect((await quotaOf(s.eventId)).occupied).toBe(0);
  });

  it('süre uzatılınca eski hatırlatma işi bir şey yapmaz, yenisi hatırlatır', async () => {
    const s = await seed({ selected: 1, userStatus: 'active' });
    await admission().publish(null, s.eventId, false);
    await deliverMail();
    const invitation = (await invitationOf(s.people[0]!.applicationId))!;
    const path = `/api/events/${s.eventId}/admission/invitations/${invitation.id}/extend`;
    const extended = await s.org.post(path, { hours: 24, reason: 'Sınav haftası nedeniyle' });
    expect(extended.status).toBe(200);
    expect(new Date(extended.body.expiresAt).getTime() - invitation.expiresAt!.getTime()).toBe(24 * HOUR);

    await admission().remind({ invitationId: invitation.id, deadlineVersion: 1 });
    await admission().remind({ invitationId: invitation.id, deadlineVersion: 2 });
    const reminders = await t.db
      .select()
      .from(emailDeliveries)
      .where(
        and(
          eq(emailDeliveries.eventId, s.eventId),
          inArray(emailDeliveries.templateKey, ['invitation_reminder']),
        ),
      );
    expect(reminders.map((row) => row.dedupeKey)).toEqual([`invitation-reminder:${invitation.id}:2`]);
  });
});

describe('davet e-postası ve yanıt süresinin sınırları', () => {
  const invitationMail = async (eventId: string) =>
    (
      await t.db
        .select()
        .from(emailDeliveries)
        .where(
          and(
            eq(emailDeliveries.eventId, eventId),
            inArray(emailDeliveries.templateKey, ['invitation', 'invitation_activate']),
          ),
        )
    )[0]!;

  it('e-posta sonrası iş yarıda kalırsa süre kaybolmaz; zamanlı iş e-postanın kabul anından başlatır', async () => {
    const s = await seed({ selected: 1 });
    await admission().publish(null, s.eventId, false);
    const service = admission() as unknown as { startResponseWindow: () => Promise<void> };
    const spy = vi.spyOn(service, 'startResponseWindow').mockRejectedValueOnce(new Error('kanca düştü'));
    try {
      await deliverMail();
    } finally {
      spy.mockRestore();
    }
    const person = s.people[0]!;
    const delivery = await invitationMail(s.eventId);
    expect(delivery.status).toBe('accepted'); // E-posta gitti; kayıt geri alınmadı, yeniden gönderilmez.
    expect((await invitationOf(person.applicationId))!.sentAt).toBeNull();

    await admission().tick();
    const started = (await invitationOf(person.applicationId))!;
    expect(started.sentAt!.getTime()).toBe(delivery.acceptedAt!.getTime());
    expect(started.expiresAt!.getTime() - started.sentAt!.getTime()).toBe(72 * HOUR);
    expect(sentTo(person.email)).toHaveLength(1);
  });

  it('kuyrukta beklerken reddedilen davetin e-postası gitmez', async () => {
    const s = await seed({ selected: 1, userStatus: 'active' });
    await admission().publish(null, s.eventId, false);
    const person = s.people[0]!;
    const invitation = (await invitationOf(person.applicationId))!;
    const declined = await (await t.signIn(person)).post(`/api/invitations/${invitation.id}/decline`);
    expect(declined.status).toBeLessThan(300);

    await deliverMail();
    expect(sentTo(person.email)).toHaveLength(0);
    expect(await invitationMail(s.eventId)).toMatchObject({
      status: 'failed',
      lastError: expect.stringContaining('açık değil'),
    });
  });

  it('son yanıt anı geçtikten sonra kabul edilen e-posta süreyi yeniden başlatamaz; davet kapanır', async () => {
    const s = await seed({ capacity: 1, selected: 1, waitlisted: 1, userStatus: 'active' });
    await admission().publish(null, s.eventId, false);
    const [person, waiting] = s.people;
    const invitation = (await invitationOf(person!.applicationId))!;
    await t.db
      .update(eventSettings)
      .set({ lastResponseAt: sql`now() + interval '1 hour'` })
      .where(eq(eventSettings.eventId, s.eventId));

    // SMTP e-postayı son yanıt anından sonra kabul etti (kuyruk gecikti): süre başlamaz.
    const late = { data: { invitationId: invitation.id }, acceptedAt: new Date(Date.now() + 2 * HOUR) };
    const service = admission() as unknown as {
      startResponseWindow: (tx: unknown, delivery: typeof late) => Promise<void>;
    };
    await t.db.transaction((tx) => service.startResponseWindow(tx, late));
    expect((await invitationOf(person!.applicationId))!.sentAt).toBeNull();

    // Son yanıt anı geçince e-posta artık hiç gönderilmez, zamanlı iş daveti kapatır.
    await t.db
      .update(eventSettings)
      .set({ lastResponseAt: sql`now() - interval '1 second'` })
      .where(eq(eventSettings.eventId, s.eventId));
    await deliverMail();
    expect(sentTo(person!.email)).toHaveLength(0);
    await admission().tick();
    expect(await statusOf(person!.applicationId)).toBe('expired');
    expect(await statusOf(waiting!.applicationId)).toBe('waitlisted'); // Son yanıt anından sonra yedek çağrılmaz.
  });

  it('arşivlenen etkinlikte yer açılsa da yedek davet edilmez; arşivdeki etkinliğin sonucu açıklanamaz', async () => {
    const s = await seed({ capacity: 1, selected: 1, waitlisted: 1, userStatus: 'active' });
    await admission().publish(null, s.eventId, false);
    await deliverMail();
    const [person, waiting] = s.people;
    const invitation = (await invitationOf(person!.applicationId))!;
    await t.db
      .update(events)
      .set({ status: 'archived', archivedAt: sql`now()` })
      .where(eq(events.id, s.eventId));
    await t.db
      .update(invitations)
      .set({ expiresAt: sql`now() - interval '1 second'` })
      .where(eq(invitations.id, invitation.id));

    await admission().tick();
    expect(await statusOf(person!.applicationId)).toBe('expired');
    expect(await statusOf(waiting!.applicationId)).toBe('waitlisted');
    expect((await quotaOf(s.eventId)).occupied).toBe(0);

    const archived = await seed({ selected: 1 });
    await t.db
      .update(events)
      .set({ status: 'archived', archivedAt: sql`now()` })
      .where(eq(events.id, archived.eventId));
    await expect(admission().publish(null, archived.eventId, false)).rejects.toThrow('yayında değil');
    expect(await statusOf(archived.people[0]!.applicationId)).toBe('selected');
  });

  it('ilk yedek boş yere davet edilince ikinci yedeğin e-postası "sıran: 1" der', async () => {
    const s = await seed({
      capacity: 2,
      selected: 1,
      waitlisted: 2,
      settings: { showWaitlistRank: true, autoInviteWaitlist: true },
    });
    await admission().publish(null, s.eventId, false);
    const [, first, second] = s.people;
    expect(await statusOf(first!.applicationId)).toBe('invited');
    await deliverMail();
    expect(sentTo(second!.email)[0]!.text).toContain('(sıran: 1)');
  });

  it('davet süresi en az yanıt süresinden kısa yazılmışsa en az süre geçerli olur; e-posta süre vaat etmez', async () => {
    const s = await seed({ selected: 1, settings: { invitationHours: 12, minResponseHours: 24 } });
    await admission().publish(null, s.eventId, false);
    await deliverMail();
    const person = s.people[0]!;
    const started = (await invitationOf(person.applicationId))!;
    expect(started.expiresAt!.getTime() - started.sentAt!.getTime()).toBe(24 * HOUR);
    const text = sentTo(person.email)[0]!.text;
    expect(text).not.toMatch(/\d+ saat/);
    expect(text).toContain(`/davet/${started.id}`);
  });

  it('zamanında kabul edilmiş ama süresi başlatılmamış davet, son yanıt anı geçse de kapanmaz', async () => {
    const s = await seed({ selected: 1, userStatus: 'active' });
    await admission().publish(null, s.eventId, false);
    const service = admission() as unknown as { startResponseWindow: () => Promise<void> };
    const spy = vi.spyOn(service, 'startResponseWindow').mockRejectedValueOnce(new Error('kanca düştü'));
    try {
      await deliverMail();
    } finally {
      spy.mockRestore();
    }
    const person = s.people[0]!;
    const invitation = (await invitationOf(person.applicationId))!;
    const delivery = await invitationMail(s.eventId);
    await t.db
      .update(emailDeliveries)
      .set({ acceptedAt: sql`now() - interval '1 hour'` })
      .where(eq(emailDeliveries.id, delivery.id));
    await t.db
      .update(eventSettings)
      .set({ lastResponseAt: sql`now() - interval '1 minute'` })
      .where(eq(eventSettings.eventId, s.eventId));

    await admission().expire(invitation.id); // Kurtarma taramasından önce süre dolumu çalışsa bile.
    const started = (await invitationOf(person.applicationId))!;
    expect(started.status).toBe('pending');
    expect(started.sentAt).not.toBeNull();
    expect(started.expiresAt!.getTime() - started.sentAt!.getTime()).toBe(24 * HOUR); // En az yanıt süresi.
    expect(await statusOf(person.applicationId)).toBe('invited');
  });

  it('son yanıt tarihi geçtikten sonra asile yer ayrılmaz; açıklamada "yerleşemedi" sayılır', async () => {
    const s = await seed({ selected: 1, settings: { lastResponseAt: new Date(Date.now() - HOUR) } });
    const result = await admission().publish(null, s.eventId, false);
    expect(result).toEqual({ invited: 0, unplaced: 1 });
    expect(await statusOf(s.people[0]!.applicationId)).toBe('selected');
    expect((await quotaOf(s.eventId)).occupied).toBe(0);
  });

  it('e-postası o an gönderilmekte olan davet, son yanıt anı geçse de kapatılmaz', async () => {
    const s = await seed({ selected: 1, userStatus: 'active' });
    await admission().publish(null, s.eventId, false);
    const person = s.people[0]!;
    const invitation = (await invitationOf(person.applicationId))!;
    const delivery = await invitationMail(s.eventId);
    await t.db.update(emailDeliveries).set({ status: 'sending' }).where(eq(emailDeliveries.id, delivery.id));
    await t.db
      .update(eventSettings)
      .set({ lastResponseAt: sql`now() - interval '1 minute'` })
      .where(eq(eventSettings.eventId, s.eventId));

    await admission().expire(invitation.id);
    expect((await invitationOf(person.applicationId))!.status).toBe('pending');

    // Gönderim yarıda kaldı ve "belirsiz" oldu: artık beklenmez, davet kapanır.
    await t.db
      .update(emailDeliveries)
      .set({ status: 'uncertain' })
      .where(eq(emailDeliveries.id, delivery.id));
    await admission().expire(invitation.id);
    expect(await statusOf(person.applicationId)).toBe('expired');
  });
});
