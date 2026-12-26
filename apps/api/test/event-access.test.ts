import { and, eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditLogs, emailDeliveries, eventRoles } from '../src/db/schema/index.js';
import { createTestApp, type TestApp, waitForBlockedQueries } from './support/app.js';

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());

const REASON = { reason: 'Test için çıkarıldı' };

async function organizerOf(eventId: string) {
  const user = await t.createUser();
  const role = await t.grant(user.id, eventId, 'organizer');
  return { user, role, client: await t.signIn(user) };
}

describe('kabul testi 07: yetkisiz etkinliğe erişim engellenir', () => {
  it('bir etkinliğin organizatörü öteki etkinliğe giremez', async () => {
    const [mine, other] = [await t.createEvent(), await t.createEvent()];
    const { client } = await organizerOf(mine.id);
    expect((await client.get(`/api/events/${mine.id}/staff`)).status).toBe(200);
    expect((await client.get(`/api/events/${other.id}/staff`)).status).toBe(403);
    expect((await client.get(`/api/events/${other.id}/audit-logs`)).status).toBe(403);
  });

  it('kendi etkinliğinin adresiyle öteki etkinliğin kaydını silemez (IDOR)', async () => {
    const [mine, other] = [await t.createEvent(), await t.createEvent()];
    const { client } = await organizerOf(mine.id);
    const victim = await t.grant((await t.createUser()).id, other.id, 'jury');
    expect((await client.delete(`/api/events/${mine.id}/staff/${victim.id}`, REASON)).status).toBe(404);
    expect(await t.db.select().from(eventRoles).where(eq(eventRoles.id, victim.id))).toHaveLength(1);
  });

  it('olmayan, bozuk ve yetkisiz etkinlik kimliği aynı cevabı alır', async () => {
    const { client } = await organizerOf((await t.createEvent()).id);
    for (const id of [randomUUID(), 'bozuk-kimlik', (await t.createEvent()).id]) {
      const response = await client.get(`/api/events/${id}/staff`);
      expect([response.status, response.body.error.code], id).toEqual([403, 'FORBIDDEN']);
    }
  });

  it('eğitmen, yardımcı, jüri ve katılımcı ekip listesini göremez; yönetici görür', async () => {
    const event = await t.createEvent();
    for (const role of ['instructor', 'assistant', 'jury', 'participant'] as const) {
      const user = await t.createUser();
      await t.grant(user.id, event.id, role);
      const client = await t.signIn(user);
      expect((await client.get(`/api/events/${event.id}/staff`)).status, role).toBe(403);
    }
    const organizer = await organizerOf(event.id);
    const admin = await t.signIn(await t.createUser({ isAdmin: true }));
    const list = await admin.get(`/api/events/${event.id}/staff`);
    expect(list.status).toBe(200);
    // Katılımcılar ekip değildir; onların listesi başka ekranda.
    const roles = list.body.map((row: { role: string }) => row.role).sort();
    expect(roles).toEqual(['assistant', 'instructor', 'jury', 'organizer']);
    expect(list.body).toContainEqual(expect.objectContaining({ id: organizer.role.id }));
  });
});

describe('panelin etkinlik çerçevesi', () => {
  it('etkinlikte rolü olan kişi kendi rollerini görür, rolü olmayan giremez', async () => {
    const [mine, other] = [await t.createEvent(), await t.createEvent()];
    const user = await t.createUser();
    await t.grant(user.id, mine.id, 'jury');
    await t.grant(user.id, mine.id, 'instructor');
    const client = await t.signIn(user);
    const response = await client.get(`/api/events/${mine.id}`);
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ id: mine.id, isAdmin: false });
    expect([...response.body.roles].sort()).toEqual(['instructor', 'jury']);
    expect((await client.get(`/api/events/${other.id}`)).status).toBe(403);
  });
});

describe('ekip yönetimi', () => {
  it('yeni kişiye hesap açar, rol verir, aktivasyon e-postası ve denetim kaydı yazar', async () => {
    const event = await t.createEvent();
    const { client, user: organizer } = await organizerOf(event.id);
    const invite = { email: 'Yeni.Juri@Ornek.test', name: 'Yeni Jüri', role: 'jury' };
    expect((await client.post(`/api/events/${event.id}/staff`, invite)).status).toBe(201);
    expect((await client.post(`/api/events/${event.id}/staff`, invite)).status).toBe(409);

    const mails = await t.db
      .select()
      .from(emailDeliveries)
      .where(eq(emailDeliveries.toEmail, 'yeni.juri@ornek.test'));
    expect(mails.map((mail) => mail.templateKey)).toEqual(['account_activation']);
    const logs = await t.db.select().from(auditLogs).where(eq(auditLogs.eventId, event.id));
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({
      action: 'event_role.granted',
      actorId: organizer.id,
      details: { role: 'jury' },
    });
  });

  it('katılımcı rolü elle verilemez', async () => {
    const event = await t.createEvent();
    const { client } = await organizerOf(event.id);
    const invite = { email: 'katilimci@ornek.test', name: 'Katılımcı Adayı', role: 'participant' };
    expect((await client.post(`/api/events/${event.id}/staff`, invite)).status).toBe(400);
  });

  it('rolü alınan kişinin yetkisi açık oturumunda hemen kalkar', async () => {
    const event = await t.createEvent();
    const [first, second] = [await organizerOf(event.id), await organizerOf(event.id)];
    expect((await second.client.get(`/api/events/${event.id}/staff`)).status).toBe(200);
    const removal = await first.client.delete(`/api/events/${event.id}/staff/${second.role.id}`, REASON);
    expect(removal.status).toBe(204);
    expect((await second.client.get(`/api/events/${event.id}/staff`)).status).toBe(403);
  });

  it('daveti bekleyen organizatör, son etkin organizatörün yerine sayılmaz', async () => {
    const event = await t.createEvent();
    const { client, role } = await organizerOf(event.id);
    const pending = await t.grant((await t.createUser({ status: 'pending' })).id, event.id, 'organizer');
    expect((await client.delete(`/api/events/${event.id}/staff/${role.id}`, REASON)).status).toBe(409);
    expect((await client.delete(`/api/events/${event.id}/staff/${pending.id}`, REASON)).status).toBe(204);
  });

  it('iki organizatör aynı anda birbirini çıkarsa da etkinlik sahipsiz kalmaz', async () => {
    const event = await t.createEvent();
    const [first, second] = [await organizerOf(event.id), await organizerOf(event.id)];
    let removals: Promise<{ status: number }[]> | undefined;
    await t.db.transaction(async (tx) => {
      // Rol satırları kilitliyken iki istek de silme adımına kadar gelip bekler, sonra birlikte devam eder.
      await tx.select().from(eventRoles).where(eq(eventRoles.eventId, event.id)).for('update');
      removals = Promise.all([
        first.client.delete(`/api/events/${event.id}/staff/${second.role.id}`, REASON),
        second.client.delete(`/api/events/${event.id}/staff/${first.role.id}`, REASON),
      ]);
      await waitForBlockedQueries(t.db, 2);
    });
    expect((await removals!).map((response) => response.status).sort()).toEqual([204, 409]);
    const left = await t.db
      .select()
      .from(eventRoles)
      .where(and(eq(eventRoles.eventId, event.id), eq(eventRoles.role, 'organizer')));
    expect(left).toHaveLength(1);
  });
});

describe('etkinlik durumu', () => {
  it('arşivlenen etkinlik okunur ama yönetici dahil kimse değiştiremez', async () => {
    const event = await t.createEvent({ status: 'archived' });
    const organizer = await organizerOf(event.id);
    const admin = await t.signIn(await t.createUser({ isAdmin: true }));
    const invite = { email: 'gec@ornek.test', name: 'Geç Kalan', role: 'jury' };
    for (const client of [organizer.client, admin]) {
      expect((await client.get(`/api/events/${event.id}/staff`)).status).toBe(200);
      const response = await client.post(`/api/events/${event.id}/staff`, invite);
      expect([response.status, response.body.error.code]).toEqual([409, 'INVALID_STATE']);
    }
  });

  it('taslak etkinlik herkese açık listede görünmez', async () => {
    const slug = `taslak-${randomUUID()}`;
    await t.createEvent({ slug, status: 'draft' });
    const published = await t.createEvent({ status: 'published' });
    const { body } = await t.client().get('/api/events?pageSize=100');
    const slugs = body.items.map((item: { slug: string }) => item.slug);
    expect(slugs).toContain(`e-${published.id}`);
    expect(slugs).not.toContain(slug);
  });

  it('etkinliği yalnızca yönetici açar; aynı adres ikinci kez kullanılamaz', async () => {
    const input = { name: 'Yeni Etkinlik', slug: 'yeni-etkinlik', year: 2027 };
    const { client } = await organizerOf((await t.createEvent()).id);
    expect((await client.post('/api/events', input)).status).toBe(403);
    const admin = await t.signIn(await t.createUser({ isAdmin: true }));
    expect((await admin.post('/api/events', input)).status).toBe(201);
    const second = await admin.post('/api/events', input);
    expect([second.status, second.body.error.code]).toEqual([409, 'CONFLICT']);
  });
});
