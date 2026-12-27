import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { auditLogs, emailDeliveries, events } from '../src/db/schema/index.js';
import { MailProcessor } from '../src/modules/mail/mail.processor.js';
import { createTestApp, type TestApp } from './support/app.js';
import { TrainingWorld } from './support/training.js';

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());

async function setup() {
  const world = new TrainingWorld(t);
  const { id } = await t.createEvent({ status: 'published', name: 'Oyun Atölyesi' });
  const organizer = await world.member(id, 'organizer');
  const juror = await world.member(id, 'jury', 'İpek Demir');
  const add = async (templateKey: string, status: 'queued' | 'accepted' | 'failed' | 'uncertain') => {
    const [row] = await t.db
      .insert(emailDeliveries)
      .values({
        eventId: id,
        userId: juror.id,
        toEmail: juror.email,
        templateKey,
        status,
        dedupeKey: `${id}:${templateKey}:${status}`,
        data: {
          eventName: 'Oyun Atölyesi',
          title: 'Son gün',
          message: 'Yarın bitiyor.',
          url: 'http://ornek.test',
        },
        lastError: status === 'failed' ? 'Bağlantı kurulamadı' : null,
      })
      .returning();
    return row!.id;
  };
  return { id, organizer, juror, add, base: `/api/events/${id}/emails` };
}

it('organizatör gönderimleri süzer, başarısız olanı yeniden gönderir; davet ve gönderilmiş e-posta yinelenmez', async () => {
  const { id, organizer, juror, add, base } = await setup();
  const failed = await add('event_reminder', 'failed');
  const accepted = await add('event_reminder', 'accepted');
  const invitation = await add('invitation', 'failed');
  const other = await setup();
  const foreign = await other.add('event_reminder', 'failed');
  expect((await juror.client.get(base)).status).toBe(403);
  expect((await juror.client.post(`${base}/${failed}/resend`)).status).toBe(403);

  const list = await organizer.client.get(`${base}?status=failed&pageSize=1`);
  expect(list.body).toMatchObject({ total: 2, items: [{ id: invitation, canResend: false }] });
  const second = await organizer.client.get(`${base}?status=failed&pageSize=1&page=2`);
  expect(second.body.items).toEqual([
    expect.objectContaining({
      id: failed,
      label: 'Etkinlik hatırlatması',
      recipient: 'İpek Demir',
      toEmail: juror.email,
      lastError: 'Bağlantı kurulamadı',
      canResend: true,
    }),
  ]);
  expect((await organizer.client.get(`${base}?status=yok`)).status).toBe(400);

  const resend = (deliveryId: string) => organizer.client.post(`${base}/${deliveryId}/resend`);
  expect((await resend(accepted)).status).toBe(409);
  expect((await resend(invitation)).status).toBe(409);
  expect((await resend(foreign)).status).toBe(404);
  // Aynı anda iki tıklama tek gönderim olur.
  const both = await Promise.all([resend(failed), resend(failed)]);
  expect(both.map(({ status }) => status).sort()).toEqual([204, 409]);

  const before = t.mail.sent.length;
  await t.app.get(MailProcessor).process({ deliveryId: failed }, { isLast: true });
  expect(t.mail.sent.slice(before)).toEqual([
    expect.objectContaining({ to: juror.email, subject: 'Oyun Atölyesi: Son gün' }),
  ]);
  const logs = await t.db
    .select({ entityId: auditLogs.entityId })
    .from(auditLogs)
    .where(and(eq(auditLogs.eventId, id), eq(auditLogs.action, 'email.requeued')));
  expect(logs).toEqual([{ entityId: failed }]);

  await t.db.update(events).set({ status: 'archived' }).where(eq(events.id, id));
  expect((await resend(failed)).status).toBe(409);
});

it('şablon yalnızca kendi değişkenlerini kabul eder, bağlantısız kaydedilmez ve gönderimde kullanılır', async () => {
  const { organizer, juror, add, base } = await setup();
  const { client } = organizer;
  const templates = (await client.get(`${base}/templates`)).body as { key: string; variables: string[] }[];
  const keys = templates.map(({ key }) => key);
  expect(keys).toContain('result_rejected');
  expect(keys).not.toContain('password_reset');
  expect(templates.find(({ key }) => key === 'event_reminder')!.variables.sort()).toEqual(
    ['eventName', 'message', 'name', 'title', 'url'].sort(),
  );
  expect((await juror.client.get(`${base}/templates`)).status).toBe(403);
  expect((await client.get(`${base}/templates/password_reset`)).status).toBe(404);
  expect((await client.get(`${base}/templates/constructor`)).status).toBe(404);

  const url = `${base}/templates/event_reminder`;
  const body = 'Selam {{ name }}, {{ message }} {{ url }}';
  const invalid = await client.put(url, { subject: '{{ deadline }}', body });
  expect(invalid.status).toBe(400);
  expect(Object.keys(invalid.body.error.fields)).toEqual(['subject']);
  const noLink = await client.put(url, { subject: 'Hatırlatma', body: 'Selam {{ name }}' });
  expect(noLink.status).toBe(400);
  expect(noLink.body.error.fields.body[0]).toContain('{{ url }}');
  expect((await client.put(url, { subject: 'Hatırlatma', body, key: 'x' })).status).toBe(400);
  expect((await client.put(url, { subject: 'Unutma: {{ title }}', body })).body).toMatchObject({
    custom: true,
  });

  const id = await add('event_reminder', 'queued');
  await t.app.get(MailProcessor).process({ deliveryId: id }, { isLast: true });
  expect(t.mail.sent.at(-1)).toMatchObject({
    subject: 'Unutma: Son gün',
    text: 'Selam İpek Demir, Yarın bitiyor. http://ornek.test',
  });
  expect((await client.delete(url)).body).toMatchObject({ custom: false });
});
