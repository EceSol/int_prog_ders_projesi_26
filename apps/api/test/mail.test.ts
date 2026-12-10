import { eq, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { emailDeliveries, emailTemplates } from '../src/db/schema/index.js';
import { MailProcessor } from '../src/modules/mail/mail.processor.js';
import { MailService } from '../src/modules/mail/mail.service.js';
import { MailError } from '../src/modules/mail/mail.transport.js';
import { createTestApp, type TestApp } from './support/app.js';

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());
beforeEach(() => {
  t.mail.sent = [];
  t.mail.failure = undefined;
});

const send = (deliveryId: string, isLast = false) =>
  t.app.get(MailProcessor).process({ deliveryId }, { isLast });

const load = async (id: string) =>
  (await t.db.select().from(emailDeliveries).where(eq(emailDeliveries.id, id)))[0]!;

const queuedJobs = async () => {
  const result = await t.db.execute(sql`select count(*) as total from pgboss.job where name = 'email.send'`);
  return Number(result.rows[0]!.total);
};

async function enqueue(dedupeKey: string = randomUUID(), eventId?: string) {
  const user = await t.createUser({ status: 'pending' });
  await t.db.transaction((tx) =>
    t.app.get(MailService).enqueue(tx, {
      dedupeKey,
      template: 'account_activation',
      to: { userId: user.id, email: user.email },
      eventId,
    }),
  );
  const [delivery] = await t.db
    .select()
    .from(emailDeliveries)
    .where(eq(emailDeliveries.dedupeKey, dedupeKey));
  return { user, delivery: delivery! };
}

describe('kabul testi 04 (altyapı): e-posta hatası işi bozmaz', () => {
  it('iş geri alınırsa e-posta kaydı da kuyruktaki iş de oluşmaz', async () => {
    const before = await queuedJobs();
    const dedupeKey = randomUUID();
    const user = await t.createUser();
    const work = t.db.transaction(async (tx) => {
      await t.app.get(MailService).enqueue(tx, {
        dedupeKey,
        template: 'account_activation',
        to: { userId: user.id, email: user.email },
      });
      throw new Error('iş başarısız');
    });
    await expect(work).rejects.toThrow('iş başarısız');
    const rows = await t.db.select().from(emailDeliveries).where(eq(emailDeliveries.dedupeKey, dedupeKey));
    expect(rows).toEqual([]);
    expect(await queuedJobs()).toBe(before);
  });

  it('geçici hatada sıraya döner, sunucu düzelince gider', async () => {
    const { delivery, user } = await enqueue();
    t.mail.failure = new MailError('temporary', 'SMTP ECONNREFUSED');
    await expect(send(delivery.id)).rejects.toThrow();
    expect(await load(delivery.id)).toMatchObject({
      status: 'queued',
      attempts: 1,
      lastError: 'SMTP ECONNREFUSED',
    });

    t.mail.failure = undefined;
    await send(delivery.id);
    expect(await load(delivery.id)).toMatchObject({ status: 'accepted', attempts: 2, lastError: null });
    expect(t.mail.sent.map((mail) => mail.to)).toEqual([user.email]);
  });

  it('son denemede ve kalıcı hatada "başarısız", belirsizde "belirsiz" olur', async () => {
    const cases = [
      ['temporary', true, 'failed'],
      ['permanent', false, 'failed'],
      ['uncertain', false, 'uncertain'],
    ] as const;
    for (const [kind, isLast, expected] of cases) {
      const { delivery } = await enqueue();
      t.mail.failure = new MailError(kind, 'SMTP hata');
      await send(delivery.id, isLast);
      expect((await load(delivery.id)).status).toBe(expected);
    }
  });

  it('gönderim sırasında çöken worker’ın e-postası kendiliğinden tekrarlanmaz', async () => {
    const { delivery } = await enqueue();
    await t.db.update(emailDeliveries).set({ status: 'sending' }).where(eq(emailDeliveries.id, delivery.id));
    await send(delivery.id);
    expect((await load(delivery.id)).status).toBe('uncertain');
    expect(t.mail.sent).toEqual([]);
  });

  it('yarıda kalan kayıtlar zamanlı işle kapanır; sürene ve işi kuyrukta duran kayda dokunulmaz', async () => {
    const create = async (status: 'sending' | 'queued', minutesAgo: number, hasJob: boolean) => {
      const { delivery } = await enqueue();
      const updatedAt = new Date(Date.now() - minutesAgo * 60_000);
      await t.db
        .update(emailDeliveries)
        .set({ status, updatedAt })
        .where(eq(emailDeliveries.id, delivery.id));
      if (!hasJob)
        await t.db.execute(sql`delete from pgboss.job where data ->> 'deliveryId' = ${delivery.id}`);
      return delivery.id;
    };
    const ids = [
      await create('sending', 31, false),
      await create('sending', 5, true),
      await create('queued', 31, false),
      await create('queued', 3 * 24 * 60, true),
    ];
    await t.app.get(MailProcessor).closeAbandoned();
    const statuses = [];
    for (const id of ids) statuses.push((await load(id)).status);
    expect(statuses).toEqual(['uncertain', 'sending', 'failed', 'queued']);
  });

  it('aynı iş iki kez çalışsa da e-posta bir kez gider', async () => {
    const { delivery } = await enqueue();
    await send(delivery.id);
    await send(delivery.id);
    expect(t.mail.sent).toHaveLength(1);
    expect((await load(delivery.id)).status).toBe('accepted');
  });

  it('aynı anahtarla ikinci e-posta oluşmaz', async () => {
    const before = await queuedJobs();
    await enqueue('ayni-anahtar');
    await enqueue('ayni-anahtar');
    expect(await queuedJobs()).toBe(before + 1);
  });
});

describe('bağlantı ve şablon', () => {
  it('gönderilen bağlantı çalışır; jeton e-posta kaydında durmaz', async () => {
    const { delivery } = await enqueue();
    await send(delivery.id);
    const token = /\/hesap\/etkinlestir#([\w-]+)/.exec(t.mail.sent[0]!.text)![1]!;
    expect(JSON.stringify(await load(delivery.id))).not.toContain(token);
    const response = await t.client().post('/api/account/activate', { token, password: 'uzun-bir-parola-1' });
    expect(response.status).toBe(204);
  });

  it('yenisi ulaşınca önceki bağlantı geçersiz olur; yenisi gidemezse önceki çalışmaya devam eder', async () => {
    const { delivery } = await enqueue();
    const resend = async () => {
      await t.db.update(emailDeliveries).set({ status: 'queued' }).where(eq(emailDeliveries.id, delivery.id));
      await send(delivery.id, true);
    };
    const tokenOf = (index: number) => /#([\w-]+)/.exec(t.mail.sent[index]!.text)![1]!;
    const activate = (token: string) =>
      t.client().post('/api/account/activate', { token, password: 'uzun-bir-parola-1' });

    await send(delivery.id);
    await resend();
    expect((await activate(tokenOf(0))).status).toBe(400);

    t.mail.failure = new MailError('temporary', 'SMTP ECONNREFUSED');
    await resend();
    expect((await load(delivery.id)).status).toBe('failed');
    expect((await activate(tokenOf(1))).status).toBe(204);
  });

  it('etkinliğin kendi şablonu genel şablonu ezer, başka etkinliği etkilemez', async () => {
    const [own, other] = [await t.createEvent(), await t.createEvent()];
    const key = 'account_activation';
    await t.db.insert(emailTemplates).values([
      { key, subject: 'Genel', body: '{{ link }}' },
      { key, eventId: own.id, subject: 'Özel\r\nBcc: baska@ornek.test', body: '{{ name }}: {{ link }}' },
    ]);
    await send((await enqueue(randomUUID(), own.id)).delivery.id);
    await send((await enqueue(randomUUID(), other.id)).delivery.id);
    // Konuya satır sonu koyup ek başlık (Bcc) eklemek mümkün olmamalı.
    expect(t.mail.sent.map((mail) => mail.subject)).toEqual(['Özel Bcc: baska@ornek.test', 'Genel']);
  });
});
