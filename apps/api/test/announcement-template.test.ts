import { ANNOUNCEMENT_EMAIL_BODY_MAX, ANNOUNCEMENT_EMAIL_SUBJECT_MAX } from '@gamejam/shared';
import { and, eq, isNull, ne } from 'drizzle-orm';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { auditLogs, emailDeliveries, emailTemplates, events } from '../src/db/schema/index.js';
import { MailProcessor } from '../src/modules/mail/mail.processor.js';
import { MAIL_TEMPLATES } from '../src/modules/mail/templates.js';
import { createTestApp, type TestApp } from './support/app.js';
import { TrainingWorld } from './support/training.js';

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t?.close());

const path = (id: string) => `/api/events/${id}/announcements/email-template`;
const template = {
  subject: '{{ eventName }} | {{ title }}',
  body: 'Merhaba {{ name }},\n\n{{ body }}\n\n{{ url }}',
};
const defaults = {
  subject: MAIL_TEMPLATES.announcement.subject,
  body: MAIL_TEMPLATES.announcement.body,
  custom: false,
};

it('organizatör taslak etkinliğe özel şablonu kaydeder, günceller ve varsayılana döndürür', async () => {
  const world = new TrainingWorld(t);
  const { id } = await t.createEvent({ status: 'draft' });
  const other = await world.event();
  const organizer = await world.member(id, 'organizer');
  const juror = await world.member(id, 'jury');
  await t.grant(organizer.id, other.id, 'organizer');
  const url = path(id);

  expect((await t.client().get(url)).status).toBe(401);
  expect((await juror.client.get(url)).status).toBe(403);
  expect((await juror.client.put(url, template)).status).toBe(403);
  expect((await juror.client.delete(url)).status).toBe(403);
  expect((await organizer.client.get(url)).body).toEqual(defaults);

  await t.db.insert(emailTemplates).values({
    eventId: id,
    key: 'account_activation',
    subject: 'Hesabınızı oluşturun',
    body: '{{ link }}',
  });
  const response = await organizer.client.put(url, template);
  expect(response.status).toBe(200);
  expect(response.body).toEqual({ ...template, custom: true });
  const update = { ...template, subject: 'Güncelleme | {{ title }}' };
  expect((await organizer.client.put(url, update)).body).toEqual({ ...update, custom: true });
  expect((await organizer.client.get(url)).body).toEqual({ ...update, custom: true });
  expect((await organizer.client.get(path(other.id))).body).toEqual(defaults);

  const reset = await organizer.client.delete(url);
  expect(reset.status).toBe(200);
  expect(reset.body).toEqual(defaults);
  expect((await organizer.client.delete(url)).body).toEqual(defaults);
  const rows = await t.db.select().from(emailTemplates).where(eq(emailTemplates.eventId, id));
  expect(rows.map(({ key }) => key)).toEqual(['account_activation']);
  const logs = await t.db.select().from(auditLogs).where(eq(auditLogs.eventId, id));
  expect(logs.map(({ action }) => action).sort()).toEqual([
    'announcement_email_template.reset',
    'announcement_email_template.updated',
    'announcement_email_template.updated',
  ]);
  expect(logs.every(({ actorId }) => actorId === organizer.id)).toBe(true);
  expect(new Set(logs.map(({ entityId }) => entityId)).size).toBe(1);
});

it('şablon gövdesi ve konu yalnızca basit değişkenlere izin verir', async () => {
  const world = new TrainingWorld(t);
  const { id } = await world.event();
  const { client } = await world.member(id, 'organizer');
  const url = path(id);
  const invalid = [
    { subject: 'Başlık\r\nBcc: kisi@example.test' },
    { subject: '\nBaşlık' },
    { subject: 'Başlık\u2028Sonraki satır' },
    { subject: ' ' },
    { subject: 'x'.repeat(ANNOUNCEMENT_EMAIL_SUBJECT_MAX + 1) },
    { body: 'x'.repeat(ANNOUNCEMENT_EMAIL_BODY_MAX + 1) },
    { body: 'Merhaba\0' },
    { body: '{% if name %}Merhaba{% endif %}' },
    { body: '{{ name | upcase }}' },
    { body: '{{ name.first }}' },
    { body: '{{ unknown }}' },
    { body: '{{ name' },
    { body: '{{{ name }}}' },
    { body: '{{ name }}}' },
    { key: 'account_activation' },
  ];
  for (const input of invalid) {
    expect(
      (await client.put(url, { ...template, ...input })).status,
      JSON.stringify(input).slice(0, 100),
    ).toBe(400);
  }
  expect((await client.get(url)).body).toEqual(defaults);

  const atLimit = { ...template, body: '{Duyuru}\n' + '{{body}}'.repeat(32) };
  expect((await client.put(url, atLimit)).status).toBe(200);
  const overLimit = await client.put(url, { ...atLimit, body: atLimit.body + '{{url}}' });
  expect(overLimit.status).toBe(400);
  expect(overLimit.body).toMatchObject({
    error: { fields: { body: ['Bu alanda en fazla 32 değişken kullanılabilir.'] } },
  });
  expect((await client.get(url)).body).toEqual({ ...atLimit, custom: true });

  await t.db.update(events).set({ status: 'archived' }).where(eq(events.id, id));
  expect((await client.put(url, template)).status).toBe(409);
  expect((await client.delete(url)).status).toBe(409);
});

it('gönderim etkinliğin şablonunu işler ve sıfırlama genel şablonu geri getirir', async () => {
  const world = new TrainingWorld(t);
  const { id } = await t.createEvent({ status: 'published', name: 'Oyun Atölyesi' });
  const { client } = await world.member(id, 'organizer');
  const juror = await world.member(id, 'jury', 'İpek Demir');
  const url = path(id);
  const general = { subject: 'Duyuru | {{ title }}', body: '{{ body }}' };
  await t.db.insert(emailTemplates).values({ key: 'announcement', ...general });
  try {
    expect((await client.get(url)).body).toEqual({ ...general, custom: false });
    expect((await client.put(url, template)).status).toBe(200);

    const announcement = {
      title: 'Salon değişti',
      body: 'Merhaba {{ name }}',
      targetRoles: ['jury'],
      sendEmail: true,
    };
    expect((await client.post(`/api/events/${id}/announcements`, announcement)).status).toBe(201);
    const [delivery] = await t.db.select().from(emailDeliveries).where(eq(emailDeliveries.eventId, id));
    await t.app.get(MailProcessor).process({ deliveryId: delivery!.id }, { isLast: true });
    expect(t.mail.sent.at(-1)).toMatchObject({
      to: juror.email,
      subject: 'Oyun Atölyesi | Salon değişti',
      text: `Merhaba İpek Demir,\n\n${announcement.body}\n\n${t.env.APP_URL}/panel/${id}/duyurular`,
    });

    expect((await client.put(url, { ...template, subject: '{{ body }}' })).status).toBe(200);
    const prefix = 'Satır devamı ';
    const body = 'Satır\u2028devamı\r\n' + '🎮'.repeat(ANNOUNCEMENT_EMAIL_SUBJECT_MAX);
    const expanded = await client.post(`/api/events/${id}/announcements`, {
      ...announcement,
      body,
    });
    expect(expanded.status).toBe(201);
    const [expandedDelivery] = await t.db
      .select()
      .from(emailDeliveries)
      .where(and(eq(emailDeliveries.eventId, id), ne(emailDeliveries.id, delivery!.id)));
    await t.app.get(MailProcessor).process({ deliveryId: expandedDelivery!.id }, { isLast: true });
    const subject = t.mail.sent.at(-1)!.subject;
    expect(subject).toBe(prefix + '🎮'.repeat(ANNOUNCEMENT_EMAIL_SUBJECT_MAX - prefix.length - 1) + '…');
    expect([...subject]).toHaveLength(ANNOUNCEMENT_EMAIL_SUBJECT_MAX);

    expect((await client.delete(url)).body).toEqual({ ...general, custom: false });
  } finally {
    await t.db
      .delete(emailTemplates)
      .where(and(isNull(emailTemplates.eventId), eq(emailTemplates.key, 'announcement')));
  }
});
