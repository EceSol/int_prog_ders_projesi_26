import { and, asc, eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { databaseNow } from '../src/common/time.js';
import type { Tx } from '../src/db/client.js';
import {
  auditLogs,
  categoryQuotas,
  criteriaSets,
  eventArchives,
  eventRoles,
  events,
  eventSettings,
  eventStages,
  faqs,
  files,
  selectionLists,
  sponsors,
  themeVersions,
  users,
} from '../src/db/schema/index.js';
import { createTestApp, type TestApp, waitForBlockedQueries } from './support/app.js';

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());

/** Veritabanı saati cevapta her zaman bu biçimde gider; tarayıcıların hepsi okuyabilir. */
const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

const DAY = 24 * 60 * 60 * 1000;
const iso = (days: number) => new Date(Date.UTC(2027, 0, 1) + days * DAY).toISOString();

/** Dört aşama, birbirini izleyen ve çakışmayan pencereler. */
const stages = (shift = 0) => ({
  application: { startsAt: iso(shift), endsAt: iso(shift + 10) },
  training: { startsAt: iso(shift + 20), endsAt: iso(shift + 27) },
  jam: { startsAt: iso(shift + 28), endsAt: iso(shift + 30) },
  results: { startsAt: iso(shift + 31), endsAt: iso(shift + 32) },
});

const THEME = {
  primary: '#112233',
  accent: '#445566',
  background: '#778899',
  font: 'system',
  layout: 'classic',
  sections: ['about', 'faq'],
};

async function organizerOf(eventId: string) {
  const user = await t.createUser();
  await t.grant(user.id, eventId, 'organizer');
  return { user, client: await t.signIn(user) };
}

async function rename(userId: string, name: string) {
  await t.db.update(users).set({ name }).where(eq(users.id, userId));
}

async function auditOf(eventId: string, action: string) {
  return t.db
    .select()
    .from(auditLogs)
    .where(and(eq(auditLogs.eventId, eventId), eq(auditLogs.action, action)))
    .orderBy(asc(auditLogs.createdAt));
}

async function settingsOf(eventId: string) {
  const [row] = await t.db.select().from(eventSettings).where(eq(eventSettings.eventId, eventId));
  return row!;
}

/** Etkinlik, yayına hazır: organizatör, başvuru tarihleri girilmiş. */
async function readyEvent(values: Partial<typeof events.$inferInsert> = {}) {
  const event = await t.createEvent(values);
  const organizer = await organizerOf(event.id);
  expect((await organizer.client.put(`/api/events/${event.id}/stages`, stages())).status).toBe(204);
  return { event, ...organizer };
}

describe('kabul testi 20: yeni tema sürümü eskisini ve başka etkinliği etkilemez', () => {
  it('her kayıt yeni sürüm açar, eski sürüm satırı değişmez, eski sürüme dönülebilir', async () => {
    const [event, other] = [await t.createEvent(), await t.createEvent()];
    const { client } = await organizerOf(event.id);

    const first = await client.post(`/api/events/${event.id}/themes`, THEME);
    expect([first.status, first.body.version]).toEqual([201, 1]);
    const [firstRow] = await t.db.select().from(themeVersions).where(eq(themeVersions.id, first.body.id));

    const changed = { ...THEME, primary: '#aa0000', font: 'pixelify', layout: 'poster', sections: ['faq'] };
    const second = await client.post(`/api/events/${event.id}/themes`, changed);
    expect([second.status, second.body.version]).toEqual([201, 2]);
    expect((await settingsOf(event.id)).activeThemeVersionId).toBe(second.body.id);

    // Eski sürüm satırı bayt bayt aynı kaldı.
    const [firstAgain] = await t.db.select().from(themeVersions).where(eq(themeVersions.id, first.body.id));
    expect(firstAgain).toEqual(firstRow);
    expect(firstAgain?.tokens).toMatchObject({ primary: '#112233', font: 'system' });

    // Başka etkinlik hiçbir şey görmedi.
    expect(await t.db.select().from(themeVersions).where(eq(themeVersions.eventId, other.id))).toHaveLength(
      0,
    );
    expect((await settingsOf(other.id)).activeThemeVersionId).toBeNull();

    // Eski sürüme dönmek: satırlar değişmez, yalnızca geçerli olan değişir.
    expect((await client.post(`/api/events/${event.id}/themes/${first.body.id}/activate`)).status).toBe(204);
    expect((await settingsOf(event.id)).activeThemeVersionId).toBe(first.body.id);
    const list = await client.get(`/api/events/${event.id}/themes`);
    expect(
      list.body.items.map((item: { version: number; active: boolean }) => [item.version, item.active]),
    ).toEqual([
      [2, false],
      [1, true],
    ]);
    const rows = await t.db.select().from(themeVersions).where(eq(themeVersions.eventId, event.id));
    expect(rows).toHaveLength(2);
    expect(rows.find((row) => row.id === first.body.id)).toEqual(firstRow);
    expect(await auditOf(event.id, 'theme.activated')).toHaveLength(1);
  });

  it('aynı anda gelen iki kayıt farklı sürüm numarası alır', async () => {
    const event = await t.createEvent();
    const { client } = await organizerOf(event.id);
    const responses = await Promise.all(
      [1, 2, 3].map((n) => client.post(`/api/events/${event.id}/themes`, { ...THEME, accent: `#00000${n}` })),
    );
    expect(responses.map((response) => response.status)).toEqual([201, 201, 201]);
    expect(responses.map((response) => response.body.version).sort()).toEqual([1, 2, 3]);
  });

  it('başka etkinliğin tema sürümü bu etkinlikte geçerli yapılamaz', async () => {
    const [mine, other] = [await t.createEvent(), await t.createEvent()];
    const [{ client }, theirs] = [await organizerOf(mine.id), await organizerOf(other.id)];
    const foreign = await theirs.client.post(`/api/events/${other.id}/themes`, THEME);
    const response = await client.post(`/api/events/${mine.id}/themes/${foreign.body.id}/activate`);
    expect(response.status).toBe(404);
    expect((await settingsOf(mine.id)).activeThemeVersionId).toBeNull();
  });

  it('görsel kimliği yalnızca o etkinliğin taranmış tema görseli olabilir', async () => {
    const [event, other] = [await t.createEvent(), await t.createEvent()];
    const { user, client } = await organizerOf(event.id);
    const image = async (eventId: string, values: Partial<typeof files.$inferInsert> = {}) => {
      const id = randomUUID();
      await t.db.insert(files).values({
        id,
        eventId,
        ownerId: user.id,
        purpose: 'theme_image',
        area: 'public',
        status: 'clean',
        originalName: 'kapak.png',
        storageKey: `test/${id}`,
        mimeType: 'image/png',
        sizeBytes: 1000,
        sha256: 'a'.repeat(64),
        receivedAt: new Date(),
        ...values,
      });
      return id;
    };
    const rejected = [
      await image(other.id), // başka etkinliğin dosyası
      await image(event.id, { status: 'quarantined' }), // taraması bitmemiş
      await image(event.id, { purpose: 'transcript' }), // başka amaçla yüklenmiş
    ];
    for (const id of rejected) {
      const response = await client.post(`/api/events/${event.id}/themes`, { ...THEME, logoFileId: id });
      expect([response.status, response.body.error.code], id).toEqual([400, 'VALIDATION_FAILED']);
      expect(response.body.error.fields.logoFileId).toBeDefined();
    }
    expect(await t.db.select().from(themeVersions).where(eq(themeVersions.eventId, event.id))).toHaveLength(
      0,
    );

    const good = await image(event.id);
    const created = await client.post(`/api/events/${event.id}/themes`, { ...THEME, coverFileId: good });
    expect(created.status).toBe(201);
    const [row] = await t.db.select().from(themeVersions).where(eq(themeVersions.id, created.body.id));
    expect(row?.coverFileId).toBe(good);
  });

  it('geçersiz renk ve bölüm değerleri reddedilir', async () => {
    const event = await t.createEvent();
    const { client } = await organizerOf(event.id);
    for (const bad of [
      { primary: 'kırmızı' },
      { accent: '#fff' },
      { background: '#112233;background:url(x)' },
      { font: 'comic-sans' },
      { layout: 'dev' },
      { sections: ['about', 'about'] },
      { sections: ['bilinmeyen'] },
    ]) {
      const response = await client.post(`/api/events/${event.id}/themes`, { ...THEME, ...bad });
      expect([response.status, JSON.stringify(bad)]).toEqual([400, JSON.stringify(bad)]);
    }
  });
});

describe('herkese açık etkinlik sayfası', () => {
  it('taslak etkinlik 404 verir, ön izleme yalnızca organizatöre açıktır', async () => {
    const event = await t.createEvent({ status: 'draft', slug: `taslak-${randomUUID()}` });
    const slug = (await t.db.select().from(events).where(eq(events.id, event.id)))[0]!.slug;
    const anonymous = t.client();
    expect((await anonymous.get(`/api/public/events/${slug}`)).status).toBe(404);
    expect((await anonymous.get(`/api/public/events/olmayan-etkinlik`)).status).toBe(404);
    expect((await anonymous.get(`/api/public/events/Bozuk%20Ad`)).status).toBe(404);
    expect((await anonymous.get(`/api/events/${event.id}/preview`)).status).toBe(401);

    const { client } = await organizerOf(event.id);
    const preview = await client.get(`/api/events/${event.id}/preview`);
    expect([preview.status, preview.body.slug, preview.body.status]).toEqual([200, slug, 'draft']);

    for (const role of ['instructor', 'assistant', 'jury', 'participant'] as const) {
      const user = await t.createUser();
      await t.grant(user.id, event.id, role);
      expect((await (await t.signIn(user)).get(`/api/events/${event.id}/preview`)).status, role).toBe(403);
    }
    const stranger = await organizerOf((await t.createEvent()).id);
    expect((await stranger.client.get(`/api/events/${event.id}/preview`)).status).toBe(403);
    const admin = await t.signIn(await t.createUser({ isAdmin: true }));
    expect((await admin.get(`/api/events/${event.id}/preview`)).status).toBe(200);
  });

  it('cevapta sponsor tutarı, not, kişilerin e-postası ve iç kimlikler yoktur', async () => {
    const slug = `acik-${randomUUID()}`;
    const {
      event,
      client,
      user: organizer,
    } = await readyEvent({
      slug,
      status: 'published',
      contactEmail: 'iletisim@ornek.test',
      description: 'Herkese açık tanıtım',
    });
    await rename(organizer.id, 'Ekin Organizatör');
    const juror = await t.createUser();
    await rename(juror.id, 'Toprak Jüri');
    await t.grant(juror.id, event.id, 'jury');
    const pending = await t.createUser({ status: 'pending' });
    await rename(pending.id, 'Bekleyen Davetli');
    await t.grant(pending.id, event.id, 'jury');
    const participant = await t.createUser();
    await rename(participant.id, 'Katılımcı Kişi');
    await t.grant(participant.id, event.id, 'participant');

    const sponsor = await client.post(`/api/events/${event.id}/sponsors`, {
      name: 'Örnek Teknoloji',
      tier: 'Altın',
      websiteUrl: 'https://ornek.test',
      supportKind: 'cash',
      amountKurus: 987654,
      supportNote: 'GİZLİ-NOT-DEĞERİ',
    });
    expect(sponsor.status).toBe(201);
    await client.post(`/api/events/${event.id}/faqs`, {
      question: 'Ücretli mi?',
      answer: 'Hayır, ücretsiz.',
    });
    await client.post(`/api/events/${event.id}/themes`, THEME);

    const response = await t.client().get(`/api/public/events/${slug}`);
    expect(response.status).toBe(200);
    const text = JSON.stringify(response.body);
    for (const secret of [
      'GİZLİ-NOT-DEĞERİ',
      '987654',
      'amountKurus',
      'supportNote',
      organizer.email,
      juror.email,
      participant.email,
      'Bekleyen Davetli',
      'Katılımcı Kişi',
      event.id,
    ]) {
      expect(text, secret).not.toContain(secret);
    }
    expect(response.body.sponsors).toEqual([
      { name: 'Örnek Teknoloji', tier: 'Altın', websiteUrl: 'https://ornek.test', logoFileId: null },
    ]);
    expect(response.body.people).toEqual([
      { name: 'Ekin Organizatör', role: 'organizer' },
      { name: 'Toprak Jüri', role: 'jury' },
    ]);
    expect(response.body).toMatchObject({
      slug,
      status: 'published',
      description: 'Herkese açık tanıtım',
      contactEmail: 'iletisim@ornek.test',
      faqs: [{ question: 'Ücretli mi?', answer: 'Hayır, ücretsiz.' }],
      theme: THEME,
    });
    expect(Object.keys(response.body.stages)).toHaveLength(4);
    expect(response.body.now).toMatch(ISO_INSTANT);
    // Oturum olmadan da açılır; etkinlik arşive alınınca da açık kalır.
    await t.db.update(events).set({ status: 'archived' }).where(eq(events.id, event.id));
    expect((await t.client().get(`/api/public/events/${slug}`)).body.status).toBe('archived');
  });

  it('tema seçilmemiş etkinlikte varsayılan tema döner', async () => {
    const event = await t.createEvent({ status: 'published' });
    const slug = (await t.db.select().from(events).where(eq(events.id, event.id)))[0]!.slug;
    const response = await t.client().get(`/api/public/events/${slug}`);
    expect(response.body.theme).toMatchObject({ layout: 'classic', font: 'system' });
  });
});

describe('etkinlik bilgileri ve yaşam döngüsü', () => {
  it('bilgiler güncellenir, değişen alanlar eski ve yeni değerleriyle denetim kaydına düşer', async () => {
    const event = await t.createEvent();
    const { client } = await organizerOf(event.id);
    const response = await client.patch(`/api/events/${event.id}`, {
      name: 'Yeni Ad',
      year: '2028',
      contactEmail: 'Ekip@Ornek.test',
      rules: 'Kurallar metni',
    });
    expect(response.status).toBe(204);
    const [row] = await t.db.select().from(events).where(eq(events.id, event.id));
    expect(row).toMatchObject({
      name: 'Yeni Ad',
      year: 2028,
      contactEmail: 'ekip@ornek.test',
      rules: 'Kurallar metni',
    });
    const [log] = await auditOf(event.id, 'event.updated');
    expect(log?.details).toMatchObject({
      before: { name: 'Test Etkinliği', year: 2026 },
      after: { name: 'Yeni Ad', year: 2028 },
    });

    // Boş bırakılan e-posta "yok" demektir; hiçbir şey değişmeyen kayıt denetim kaydı yazmaz.
    expect((await client.patch(`/api/events/${event.id}`, { contactEmail: '' })).status).toBe(204);
    expect((await t.db.select().from(events).where(eq(events.id, event.id)))[0]?.contactEmail).toBeNull();
    expect((await client.patch(`/api/events/${event.id}`, { name: 'Yeni Ad' })).status).toBe(204);
    expect(await auditOf(event.id, 'event.updated')).toHaveLength(2);
  });

  it('geçersiz bilgi 400, boş istek 400, kullanılan kısa ad 409 verir', async () => {
    const [event, other] = [await t.createEvent(), await t.createEvent()];
    const { client } = await organizerOf(event.id);
    for (const bad of [
      {},
      { name: 'a' },
      { year: 1999 },
      { year: 'abc' },
      { contactEmail: 'bozuk' },
      { slug: 'Büyük Harf' },
    ]) {
      expect((await client.patch(`/api/events/${event.id}`, bad)).status, JSON.stringify(bad)).toBe(400);
    }
    const otherSlug = (await t.db.select().from(events).where(eq(events.id, other.id)))[0]!.slug;
    const taken = await client.patch(`/api/events/${event.id}`, { slug: otherSlug });
    expect([taken.status, taken.body.error.code]).toEqual([409, 'CONFLICT']);
  });

  it('kısa ad yalnızca taslakken değişir', async () => {
    const { event, client } = await readyEvent();
    expect((await client.patch(`/api/events/${event.id}`, { slug: 'taslakta-degisen-ad' })).status).toBe(204);
    expect((await client.post(`/api/events/${event.id}/publish`)).status).toBe(204);
    const blocked = await client.patch(`/api/events/${event.id}`, { slug: 'yayinda-degisen-ad' });
    expect([blocked.status, blocked.body.error.code]).toEqual([409, 'INVALID_STATE']);
    // Aynı değeri yeniden göndermek (form hep tüm alanları yollar) hata değildir.
    expect(
      (await client.patch(`/api/events/${event.id}`, { slug: 'taslakta-degisen-ad', name: 'Yayında Ad' }))
        .status,
    ).toBe(204);
    const [row] = await t.db.select().from(events).where(eq(events.id, event.id));
    expect([row?.slug, row?.name]).toEqual(['taslakta-degisen-ad', 'Yayında Ad']);
  });

  it('başvuru tarihleri girilmeden yayınlanmaz; yayın ve arşiv geri alınmaz, denetim kaydı yazar', async () => {
    const event = await t.createEvent();
    const { client } = await organizerOf(event.id);
    const early = await client.post(`/api/events/${event.id}/publish`);
    expect([early.status, early.body.error.code]).toEqual([409, 'INVALID_STATE']);

    expect((await client.put(`/api/events/${event.id}/stages`, stages())).status).toBe(204);
    expect(
      (await client.post(`/api/events/${event.id}/archive`, { reason: 'Daha yayında değil' })).status,
    ).toBe(409);
    expect((await client.post(`/api/events/${event.id}/publish`)).status).toBe(204);
    const [published] = await t.db.select().from(events).where(eq(events.id, event.id));
    expect(published?.status).toBe('published');
    expect(published?.publishedAt).toBeInstanceOf(Date);
    expect((await client.post(`/api/events/${event.id}/publish`)).status).toBe(409);

    expect((await client.post(`/api/events/${event.id}/archive`, {})).status).toBe(400);
    expect((await client.post(`/api/events/${event.id}/archive`, { reason: 'kısa' })).status).toBe(400);
    expect(
      (await client.post(`/api/events/${event.id}/archive`, { reason: 'Etkinlik tamamlandı' })).status,
    ).toBe(204);
    const [archived] = await t.db.select().from(events).where(eq(events.id, event.id));
    expect(archived?.status).toBe('archived');
    expect(archived?.archivedAt).toBeInstanceOf(Date);
    expect((await client.post(`/api/events/${event.id}/archive`, { reason: 'Yeniden arşiv' })).status).toBe(
      409,
    );

    expect(await auditOf(event.id, 'event.published')).toHaveLength(1);
    const [archiveLog] = await auditOf(event.id, 'event.archived');
    expect(archiveLog?.reason).toBe('Etkinlik tamamlandı');
  });

  it('yayınlamak ve arşivlemek yalnızca organizatörün işidir', async () => {
    const { event } = await readyEvent();
    for (const role of ['instructor', 'assistant', 'jury', 'participant'] as const) {
      const user = await t.createUser();
      await t.grant(user.id, event.id, role);
      const client = await t.signIn(user);
      expect((await client.post(`/api/events/${event.id}/publish`)).status, role).toBe(403);
      expect(
        (await client.post(`/api/events/${event.id}/archive`, { reason: 'Yetkisiz deneme' })).status,
        role,
      ).toBe(403);
    }
  });

  it('arşivlenmiş etkinlik değiştirilemez; okunabilir', async () => {
    const { event, client } = await readyEvent();
    await client.post(`/api/events/${event.id}/publish`);
    await client.post(`/api/events/${event.id}/archive`, { reason: 'Etkinlik tamamlandı' });
    const writes: [string, string, unknown][] = [
      ['patch', `/api/events/${event.id}`, { name: 'Değişmesin' }],
      ['put', `/api/events/${event.id}/stages`, stages(100)],
      [
        'put',
        `/api/events/${event.id}/quotas/programmer`,
        { capacity: 5, waitlistCapacity: 1, reason: 'Arşivde deneme' },
      ],
      ['patch', `/api/events/${event.id}/settings`, { teamCount: 3 }],
      ['post', `/api/events/${event.id}/themes`, THEME],
      ['post', `/api/events/${event.id}/faqs`, { question: 'Soru burada?', answer: 'Cevap' }],
      ['post', `/api/events/${event.id}/sponsors`, { name: 'Geç Sponsor' }],
    ];
    for (const [method, path, body] of writes) {
      const response = await client.request(method.toUpperCase(), path, body);
      expect([response.status, response.body.error.code], `${method} ${path}`).toEqual([
        409,
        'INVALID_STATE',
      ]);
    }
    expect((await client.get(`/api/events/${event.id}/settings-overview`)).status).toBe(200);
    expect((await client.get(`/api/events/${event.id}/preview`)).status).toBe(200);
  });

  it('panel çerçevesi aşama tarihlerini ve sunucu saatini de döner', async () => {
    const { event } = await readyEvent();
    const user = await t.createUser();
    await t.grant(user.id, event.id, 'participant');
    const response = await (await t.signIn(user)).get(`/api/events/${event.id}`);
    expect(response.body.stages.map((stage: { stage: string }) => stage.stage)).toEqual([
      'application',
      'training',
      'jam',
      'results',
    ]);
    expect(response.body.now).toMatch(ISO_INSTANT);
  });
});

describe('ayarlar yalnızca organizatörün', () => {
  it('eğitmen, yardımcı, jüri ve katılımcı hiçbir ayarı değiştiremez ya da göremez (403)', async () => {
    const { event } = await readyEvent();
    const calls: [string, string, unknown?][] = [
      ['get', `/api/events/${event.id}/settings-overview`],
      ['patch', `/api/events/${event.id}`, { name: 'Yetkisiz Ad' }],
      ['put', `/api/events/${event.id}/stages`, stages()],
      [
        'put',
        `/api/events/${event.id}/quotas/programmer`,
        { capacity: 30, waitlistCapacity: 1, reason: 'Yetkisiz deneme' },
      ],
      ['patch', `/api/events/${event.id}/settings`, { teamCount: 2 }],
      ['get', `/api/events/${event.id}/themes`],
      ['post', `/api/events/${event.id}/themes`, THEME],
      ['post', `/api/events/${event.id}/faqs`, { question: 'Soru burada?', answer: 'Cevap' }],
      ['post', `/api/events/${event.id}/sponsors`, { name: 'Yetkisiz Sponsor' }],
      ['get', `/api/events/${event.id}/sponsors`],
    ];
    for (const role of ['instructor', 'assistant', 'jury', 'participant'] as const) {
      const user = await t.createUser();
      await t.grant(user.id, event.id, role);
      const client = await t.signIn(user);
      for (const [method, path, body] of calls) {
        const response = await client.request(
          method.toUpperCase(),
          path,
          method === 'get' ? undefined : body,
        );
        expect(response.status, `${role} ${method} ${path}`).toBe(403);
      }
    }
    expect((await t.db.select().from(events).where(eq(events.id, event.id)))[0]?.name).toBe('Test Etkinliği');
    expect(await t.db.select().from(sponsors).where(eq(sponsors.eventId, event.id))).toHaveLength(0);
  });

  it('başka etkinliğin organizatörü bu etkinliğin ayarlarına dokunamaz', async () => {
    const [mine, other] = [await t.createEvent(), await t.createEvent()];
    const { client } = await organizerOf(mine.id);
    expect((await client.patch(`/api/events/${other.id}/settings`, { teamCount: 2 })).status).toBe(403);
    expect((await client.put(`/api/events/${other.id}/stages`, stages())).status).toBe(403);
    expect((await settingsOf(other.id)).teamCount).toBe(8);
  });

  it('yönetim listesi yalnızca sistem yöneticisine açıktır ve her durumu gösterir', async () => {
    const [draft, published, archived] = [
      await t.createEvent({ status: 'draft', name: 'Liste Taslak', year: 2031 }),
      await t.createEvent({ status: 'published', name: 'Liste Yayın', year: 2031 }),
      await t.createEvent({ status: 'archived', name: 'Liste Arşiv', year: 2030 }),
    ];
    const { client } = await organizerOf(draft.id);
    expect((await client.get('/api/admin/events')).status).toBe(403);
    const admin = await t.signIn(await t.createUser({ isAdmin: true }));

    const all = await admin.get('/api/admin/events?pageSize=100&search=Liste');
    expect(all.body.items.map((item: { id: string }) => item.id).sort()).toEqual(
      [draft.id, published.id, archived.id].sort(),
    );
    expect(all.body.items[0]).toMatchObject({ year: 2031 });
    const onlyDrafts = await admin.get('/api/admin/events?status=draft&search=Liste');
    expect(onlyDrafts.body.items.map((item: { id: string }) => item.id)).toEqual([draft.id]);
    const byYear = await admin.get('/api/admin/events?year=2030&search=Liste');
    expect(byYear.body.items.map((item: { id: string }) => item.id)).toEqual([archived.id]);
    expect(byYear.body.total).toBe(1);
    expect((await admin.get('/api/admin/events?status=bilinmeyen')).status).toBe(400);
    expect((await admin.get('/api/admin/events?pageSize=1000')).status).toBe(400);
  });
});

describe('takvim', () => {
  it('aşamalar kaydedilir; datetime-local değeri İstanbul saati olarak yorumlanır', async () => {
    const event = await t.createEvent();
    const { client } = await organizerOf(event.id);
    const body = {
      application: { startsAt: '2027-03-01T10:00', endsAt: '2027-03-10T23:59' },
      training: { startsAt: '2027-04-01T09:30', endsAt: '2027-04-08T17:00' },
      jam: { startsAt: '2027-04-10T09:00', endsAt: '2027-04-12T18:00' },
      results: { startsAt: '2027-04-15T14:00', endsAt: '2027-04-15T16:00' },
    };
    expect((await client.put(`/api/events/${event.id}/stages`, body)).status).toBe(204);
    const [application] = await t.db
      .select()
      .from(eventStages)
      .where(and(eq(eventStages.eventId, event.id), eq(eventStages.stage, 'application')));
    // İstanbul 10:00 = UTC 07:00 (kış ve yaz fark etmez, Türkiye UTC+3'te sabit).
    expect(application?.startsAt.toISOString()).toBe('2027-03-01T07:00:00.000Z');
    expect(application?.endsAt.toISOString()).toBe('2027-03-10T20:59:00.000Z');

    const overview = await client.get(`/api/events/${event.id}/settings-overview`);
    expect(overview.body.stages.map((stage: { stage: string }) => stage.stage)).toEqual([
      'application',
      'training',
      'jam',
      'results',
    ]);
    const [log] = await auditOf(event.id, 'event_stages.updated');
    expect(log?.details).toMatchObject({
      before: { application: null },
      after: { application: { startsAt: '2027-03-01T07:00:00.000Z' } },
    });
  });

  it('başlangıç bitişten önce olmalı; aşamalar çakışamaz ve sıra bozulamaz', async () => {
    const event = await t.createEvent();
    const { client } = await organizerOf(event.id);
    const put = (body: unknown) => client.put(`/api/events/${event.id}/stages`, body);

    const reversed = await put({ ...stages(), jam: { startsAt: iso(30), endsAt: iso(28) } });
    expect(reversed.status).toBe(400);
    expect(reversed.body.error.fields['jam.endsAt']).toBeDefined();

    const equal = await put({ ...stages(), jam: { startsAt: iso(28), endsAt: iso(28) } });
    expect(equal.status).toBe(400);

    // Eğitim, başvuru bitmeden başlıyor.
    const overlapping = await put({ ...stages(), training: { startsAt: iso(5), endsAt: iso(27) } });
    expect(overlapping.status).toBe(400);
    expect(overlapping.body.error.fields['training.startsAt']).toBeDefined();

    // Bir aşamanın bitişi sonrakinin başlangıcına eşit olabilir (peş peşe).
    const touching = await put({ ...stages(), training: { startsAt: iso(10), endsAt: iso(27) } });
    expect(touching.status).toBe(204);

    for (const bad of [
      {},
      { application: stages().application },
      { ...stages(), jam: { startsAt: 'dün', endsAt: iso(30) } },
    ]) {
      expect((await put(bad)).status).toBe(400);
    }
    expect(await t.db.select().from(eventStages).where(eq(eventStages.eventId, event.id))).toHaveLength(4);
  });

  it('31 Şubat gibi var olmayan tarih reddedilir', async () => {
    const event = await t.createEvent();
    const { client } = await organizerOf(event.id);
    const response = await client.put(`/api/events/${event.id}/stages`, {
      ...stages(),
      application: { startsAt: '2027-02-31T10:00', endsAt: '2027-03-10T10:00' },
    });
    expect(response.status).toBe(400);
  });

  it('seçim listesi kesinleştikten sonra başvuru tarihi değişmez; diğer aşamalar değişir', async () => {
    const { event, client, user } = await readyEvent();
    const [set] = await t.db
      .insert(criteriaSets)
      .values({ eventId: event.id, kind: 'selection', version: 1 })
      .returning();
    await t.db.insert(selectionLists).values({
      eventId: event.id,
      version: 1,
      status: 'final',
      criteriaSetId: set!.id,
      createdBy: user.id,
    });

    const moved = await client.put(`/api/events/${event.id}/stages`, stages(5));
    expect([moved.status, moved.body.error.code]).toEqual([409, 'INVALID_STATE']);

    const sameApplication = { ...stages(), jam: { startsAt: iso(29), endsAt: iso(30) } };
    expect((await client.put(`/api/events/${event.id}/stages`, sameApplication)).status).toBe(204);
    const [jam] = await t.db
      .select()
      .from(eventStages)
      .where(and(eq(eventStages.eventId, event.id), eq(eventStages.stage, 'jam')));
    expect(jam?.startsAt.toISOString()).toBe(iso(29));
    const overview = await client.get(`/api/events/${event.id}/settings-overview`);
    expect(overview.body.selectionListFinal).toBe(true);
  });

  it('eğitim, son yanıt tarihinden önce başlayamaz', async () => {
    const { event, client } = await readyEvent();
    await client.patch(`/api/events/${event.id}/settings`, {
      lastWaitlistInviteAt: iso(12),
      lastResponseAt: iso(15),
    });
    // Eğitim 14. günde başlamak istiyor ama son yanıt 15. günde.
    const early = await client.put(`/api/events/${event.id}/stages`, {
      ...stages(),
      training: { startsAt: iso(14), endsAt: iso(27) },
    });
    expect([early.status, early.body.error.code]).toEqual([409, 'INVALID_STATE']);
    expect((await client.put(`/api/events/${event.id}/stages`, stages())).status).toBe(204);
  });
});

describe('kontenjan', () => {
  it('kapasite, dolu yerin altına inemez', async () => {
    const event = await t.createEvent();
    await t.db
      .insert(categoryQuotas)
      .values({ eventId: event.id, category: 'programmer', capacity: 5, waitlistCapacity: 2, occupied: 3 });
    const { client } = await organizerOf(event.id);
    const path = `/api/events/${event.id}/quotas/programmer`;

    const below = await client.put(path, {
      capacity: 2,
      waitlistCapacity: 1,
      reason: 'Kapasiteyi düşürmek istiyoruz',
    });
    expect([below.status, below.body.error.code]).toEqual([409, 'INVALID_STATE']);
    expect(below.body.error.message).toBe('Dolu yerin altına inilemez: 3 kişi davetli ya da onaylı');
    const [untouched] = await t.db.select().from(categoryQuotas).where(eq(categoryQuotas.eventId, event.id));
    expect([untouched?.capacity, untouched?.waitlistCapacity]).toEqual([5, 2]);

    expect(
      (await client.put(path, { capacity: 3, waitlistCapacity: 0, reason: 'Tam dolu yere indirildi' }))
        .status,
    ).toBe(204);
    const [row] = await t.db.select().from(categoryQuotas).where(eq(categoryQuotas.eventId, event.id));
    expect([row?.capacity, row?.waitlistCapacity, row?.occupied]).toEqual([3, 0, 3]);
    const [log] = await auditOf(event.id, 'quota.updated');
    expect(log).toMatchObject({ reason: 'Tam dolu yere indirildi' });
    expect(log?.details).toMatchObject({
      category: 'programmer',
      before: { capacity: 5 },
      after: { capacity: 3 },
    });
  });

  it('gerekçe zorunlu, değerler sınırlar içinde, kategori bilinen biri olmalı', async () => {
    const event = await t.createEvent();
    const { client } = await organizerOf(event.id);
    const path = `/api/events/${event.id}/quotas/designer`;
    for (const bad of [
      { capacity: 5, waitlistCapacity: 1 },
      { capacity: 5, waitlistCapacity: 1, reason: 'kısa' },
      { capacity: -1, waitlistCapacity: 1, reason: 'Eksi kapasite' },
      { capacity: 5, waitlistCapacity: -2, reason: 'Eksi yedek' },
      { capacity: '', waitlistCapacity: 1, reason: 'Boş kapasite' },
      { capacity: 1.5, waitlistCapacity: 1, reason: 'Ondalık kapasite' },
    ]) {
      expect((await client.put(path, bad)).status, JSON.stringify(bad)).toBe(400);
    }
    const unknown = await client.put(`/api/events/${event.id}/quotas/yazilimci`, {
      capacity: 5,
      waitlistCapacity: 1,
      reason: 'Bilinmeyen kategori',
    });
    expect(unknown.status).toBe(400);
  });

  it('satırı olmayan kategori ilk kayıtta açılır', async () => {
    const event = await t.createEvent();
    const { client } = await organizerOf(event.id);
    expect(
      (
        await client.put(`/api/events/${event.id}/quotas/designer`, {
          capacity: 8,
          waitlistCapacity: 4,
          reason: 'İlk kontenjan',
        })
      ).status,
    ).toBe(204);
    const overview = await client.get(`/api/events/${event.id}/settings-overview`);
    expect(overview.body.quotas).toEqual([
      { category: 'designer', capacity: 8, waitlistCapacity: 4, occupied: 0 },
    ]);
  });
});

describe('kurallar', () => {
  it('bir bölümü kaydeder, ötekilere dokunmaz; dosya kotaları megabayt girilir ve bayt saklanır', async () => {
    const event = await t.createEvent();
    const { client } = await organizerOf(event.id);
    const response = await client.patch(`/api/events/${event.id}/settings`, {
      evaluatorsPerApplication: '3',
      scoreThreshold: 40,
      tieBreakers: 'gpa,priority',
      priorityClassYears: '3, 2, 3',
      showWaitlistRank: 'true',
      selectionResultsAt: '2027-05-01T12:00',
      userStorageLimitMb: 600,
    });
    expect(response.status).toBe(204);
    const row = await settingsOf(event.id);
    expect(row).toMatchObject({
      evaluatorsPerApplication: 3,
      scoreThreshold: 40,
      tieBreakers: ['gpa', 'priority'],
      priorityClassYears: [2, 3],
      showWaitlistRank: true,
      userStorageLimitBytes: 600 * 1024 * 1024,
      teamCount: 8, // dokunulmadı
      autoInviteWaitlist: true,
    });
    expect(row.selectionResultsAt?.toISOString()).toBe('2027-05-01T09:00:00.000Z');

    const overview = await client.get(`/api/events/${event.id}/settings-overview`);
    expect(overview.body.settings).toMatchObject({
      evaluatorsPerApplication: 3,
      userStorageLimitMb: 600,
      eventStorageLimitMb: 10240,
      maxGameBuildMb: 50,
      tieBreakers: ['gpa', 'priority'],
    });
    const [log] = await auditOf(event.id, 'event_settings.updated');
    expect(log?.details).toMatchObject({
      before: { evaluatorsPerApplication: 2 },
      after: { evaluatorsPerApplication: 3 },
    });

    // Onay kutusu işaretini kaldırınca "false" gelir ve kapanır.
    expect(
      (await client.patch(`/api/events/${event.id}/settings`, { showWaitlistRank: 'false' })).status,
    ).toBe(204);
    expect((await settingsOf(event.id)).showWaitlistRank).toBe(false);
  });

  it('e-posta alan adları küçük harfe çevrilir, @ olmadan ve geçerli biçimde olmalı', async () => {
    const event = await t.createEvent();
    const { client } = await organizerOf(event.id);
    const path = `/api/events/${event.id}/settings`;
    expect(
      (
        await client.patch(path, {
          allowedEmailDomains: ['OGR.Ornek.EDU.tr', 'ogr.ornek.edu.tr', 'Mail.Ornek.test'],
        })
      ).status,
    ).toBe(204);
    expect((await settingsOf(event.id)).allowedEmailDomains).toEqual(['ogr.ornek.edu.tr', 'mail.ornek.test']);
    expect((await client.patch(path, { allowedEmailDomains: 'a.ornek.test\nb.ornek.test' })).status).toBe(
      204,
    );
    expect((await settingsOf(event.id)).allowedEmailDomains).toEqual(['a.ornek.test', 'b.ornek.test']);
    expect((await client.patch(path, { allowedEmailDomains: '' })).status).toBe(204);
    expect((await settingsOf(event.id)).allowedEmailDomains).toEqual([]);
    for (const bad of [
      '@ogr.ornek.edu.tr',
      'kisi@ogr.ornek.edu.tr',
      'bosluklu alan',
      'tekparca',
      '-kotu.test',
      'https://ornek.test',
      'a..b.test',
    ]) {
      const response = await client.patch(path, { allowedEmailDomains: [bad] });
      expect(response.status, bad).toBe(400);
    }
  });

  it('veritabanı sınırlarını aşan ya da anlamsız değerler 400 verir', async () => {
    const event = await t.createEvent();
    const { client } = await organizerOf(event.id);
    const before = await settingsOf(event.id);
    const bad: Record<string, unknown>[] = [
      {},
      { unknownField: 1 },
      { evaluatorsPerApplication: 0 },
      { scoreThreshold: 101 },
      { scoreThreshold: -1 },
      { scoreGapAlert: 'çok' },
      { priorityClassPoints: -5 },
      { previousRejectionPoints: 101 },
      { invitationHours: 0 },
      { minResponseHours: 1000 },
      { attendanceThreshold: 150 },
      { lateCountsAsPercent: -1 },
      { teamCount: 0 },
      { programmersPerTeam: -1 },
      { programmersPerTeam: 0, designersPerTeam: 0 },
      { tieBreakers: ['gpa', 'gpa'] },
      { tieBreakers: ['rastgele'] },
      { priorityClassYears: [0] },
      { priorityClassYears: ['x'] },
      { showWaitlistRank: 'belki' },
      { autoInviteWaitlist: 1 },
      { selectionResultsAt: 'yarın' },
      { votingStartsAt: iso(5), votingEndsAt: iso(4) },
      { lastWaitlistInviteAt: iso(5), lastResponseAt: iso(5) },
      { userStorageLimitMb: 0 },
      { maxGameBuildMb: 'büyük' },
      { evaluatorsPerApplication: '' },
    ];
    for (const body of bad) {
      const response = await client.patch(`/api/events/${event.id}/settings`, body);
      expect([response.status, JSON.stringify(body)]).toEqual([400, JSON.stringify(body)]);
    }
    expect(await settingsOf(event.id)).toEqual(before);
  });

  it('yalnızca biri değişen tarih de diğeriyle tutarlı kalmalı; son yanıt eğitimden önce olmalı', async () => {
    const { event, client } = await readyEvent();
    const path = `/api/events/${event.id}/settings`;
    expect((await client.patch(path, { lastResponseAt: iso(15) })).status).toBe(204);

    // Yedek daveti, kayıtlı son yanıt tarihinden sonra olamaz; hata gönderilen alanda görünür.
    const late = await client.patch(path, { lastWaitlistInviteAt: iso(16) });
    expect(late.status).toBe(400);
    expect(Object.keys(late.body.error.fields)).toEqual(['lastWaitlistInviteAt']);
    expect((await client.patch(path, { lastWaitlistInviteAt: iso(12) })).status).toBe(204);
    const earlyResponse = await client.patch(path, { lastResponseAt: iso(11) });
    expect(Object.keys(earlyResponse.body.error.fields)).toEqual(['lastResponseAt']);

    // Eğitim 20. günde başlıyor: son yanıt bundan önce olmalı.
    const afterTraining = await client.patch(path, { lastResponseAt: iso(21) });
    expect(afterTraining.status).toBe(400);
    expect(afterTraining.body.error.fields.lastResponseAt).toBeDefined();

    // Takımda bir kişi bile kalmıyorsa reddedilir: yalnızca biri gönderilse de.
    expect((await client.patch(path, { programmersPerTeam: 0, designersPerTeam: 1 })).status).toBe(204);
    const empty = await client.patch(path, { designersPerTeam: 0 });
    expect([empty.status, Object.keys(empty.body.error.fields)]).toEqual([400, ['designersPerTeam']]);
  });
});

describe('SSS ve sponsorlar', () => {
  it('SSS eklenir, güncellenir, sıralanır ve silinir', async () => {
    const event = await t.createEvent();
    const { client } = await organizerOf(event.id);
    const ids: string[] = [];
    for (const question of ['Birinci soru?', 'İkinci soru?', 'Üçüncü soru?']) {
      const created = await client.post(`/api/events/${event.id}/faqs`, {
        question,
        answer: `${question} cevabı`,
      });
      expect(created.status).toBe(201);
      ids.push(created.body.id);
    }
    const names = async () =>
      (await client.get(`/api/events/${event.id}/faqs`)).body.map(
        (faq: { question: string }) => faq.question,
      );
    expect(await names()).toEqual(['Birinci soru?', 'İkinci soru?', 'Üçüncü soru?']);

    expect(
      (await client.put(`/api/events/${event.id}/faqs/order`, { ids: [ids[2], ids[0], ids[1]] })).status,
    ).toBe(204);
    expect(await names()).toEqual(['Üçüncü soru?', 'Birinci soru?', 'İkinci soru?']);

    expect(
      (await client.patch(`/api/events/${event.id}/faqs/${ids[0]}`, { answer: 'Yeni cevap' })).status,
    ).toBe(204);
    expect((await t.db.select().from(faqs).where(eq(faqs.id, ids[0]!)))[0]?.answer).toBe('Yeni cevap');
    expect((await client.patch(`/api/events/${event.id}/faqs/${ids[0]}`, {})).status).toBe(400);
    expect((await client.post(`/api/events/${event.id}/faqs`, { question: 'ab', answer: '' })).status).toBe(
      400,
    );

    // Eksik ya da fazla kimlikle sıralama reddedilir.
    expect((await client.put(`/api/events/${event.id}/faqs/order`, { ids: [ids[0]] })).status).toBe(409);
    expect(
      (await client.put(`/api/events/${event.id}/faqs/order`, { ids: [ids[0], ids[0], ids[1]] })).status,
    ).toBe(400);
    expect(
      (await client.put(`/api/events/${event.id}/faqs/order`, { ids: [ids[0], ids[1], randomUUID()] }))
        .status,
    ).toBe(409);

    expect((await client.delete(`/api/events/${event.id}/faqs/${ids[1]}`)).status).toBe(204);
    expect(await names()).toEqual(['Üçüncü soru?', 'Birinci soru?']);
    expect((await client.delete(`/api/events/${event.id}/faqs/${ids[1]}`)).status).toBe(404);
  });

  it('sponsor eklenir; tutar liraya çevrilerek kuruş saklanır, yalnızca https bağlantı kabul edilir', async () => {
    const event = await t.createEvent();
    const { client } = await organizerOf(event.id);
    const path = `/api/events/${event.id}/sponsors`;
    const fromForm = await client.post(path, {
      name: 'Formdan Gelen',
      amountKurus: '1.500,50',
      websiteUrl: '',
      supportKind: 'cash',
    });
    expect(fromForm.status).toBe(400); // binlik ayırıcı yok: "1500,50" biçimi beklenir
    const ok = await client.post(path, {
      name: 'Formdan Gelen',
      amountKurus: '1500,50',
      websiteUrl: '',
      supportKind: 'cash',
      tier: 'Gümüş',
    });
    expect(ok.status).toBe(201);
    const fromJson = await client.post(path, {
      name: 'Jsondan Gelen',
      amountKurus: 250000,
      supportKind: 'cash',
    });
    expect(fromJson.status).toBe(201);
    const rows = await client.get(path);
    expect(
      rows.body.map((row: { name: string; amountKurus: number | null; websiteUrl: string | null }) => [
        row.name,
        row.amountKurus,
        row.websiteUrl,
      ]),
    ).toEqual([
      ['Formdan Gelen', 150050, null],
      ['Jsondan Gelen', 250000, null],
    ]);
    for (const bad of [
      { name: 'Kötü Bağlantı', websiteUrl: 'http://ornek.test' },
      { name: 'Kötü Bağlantı', websiteUrl: 'javascript:alert(1)' },
      { name: 'Eksi Tutar', amountKurus: -5 },
      { name: 'Ondalık Kuruş', amountKurus: 10.5 },
      { name: 'Bilinmeyen Tür', supportKind: 'altın' },
      { name: 'x' },
    ]) {
      expect((await client.post(path, bad)).status, JSON.stringify(bad)).toBe(400);
    }
    expect(await auditOf(event.id, 'sponsor.created')).toHaveLength(2);
  });

  it('sponsor güncellenir, sıralanır ve silinir; her değişiklik denetim kaydına düşer', async () => {
    const event = await t.createEvent();
    const { client } = await organizerOf(event.id);
    const path = `/api/events/${event.id}/sponsors`;
    const [a, b] = [
      await client.post(path, { name: 'Sponsor A' }),
      await client.post(path, { name: 'Sponsor B' }),
    ];
    expect(
      (
        await client.patch(`${path}/${a.body.id}`, {
          amountKurus: 500000,
          tier: 'Altın',
          websiteUrl: 'https://a.ornek.test',
        })
      ).status,
    ).toBe(204);
    expect((await client.patch(`${path}/${a.body.id}`, { websiteUrl: '' })).status).toBe(204);
    expect((await t.db.select().from(sponsors).where(eq(sponsors.id, a.body.id)))[0]).toMatchObject({
      amountKurus: 500000,
      tier: 'Altın',
      websiteUrl: null,
    });
    expect((await client.put(`${path}/order`, { ids: [b.body.id, a.body.id] })).status).toBe(204);
    expect((await client.get(path)).body.map((row: { name: string }) => row.name)).toEqual([
      'Sponsor B',
      'Sponsor A',
    ]);
    expect((await client.delete(`${path}/${b.body.id}`)).status).toBe(204);
    expect(await t.db.select().from(sponsors).where(eq(sponsors.eventId, event.id))).toHaveLength(1);
    expect((await auditOf(event.id, 'sponsor.updated')).length).toBe(2);
    expect(await auditOf(event.id, 'sponsor.deleted')).toHaveLength(1);
  });

  it('başka etkinliğin SSS ve sponsor kaydına bu etkinliğin adresiyle erişilemez (IDOR)', async () => {
    const [mine, other] = [await t.createEvent(), await t.createEvent()];
    const [{ client }, theirs] = [await organizerOf(mine.id), await organizerOf(other.id)];
    const faq = await theirs.client.post(`/api/events/${other.id}/faqs`, {
      question: 'Gizli soru mu?',
      answer: 'Başkasının cevabı',
    });
    const sponsor = await theirs.client.post(`/api/events/${other.id}/sponsors`, {
      name: 'Başkasının Sponsoru',
      amountKurus: 100,
    });
    const [myFaq, mySponsor] = [
      await client.post(`/api/events/${mine.id}/faqs`, {
        question: 'Benim sorum mu?',
        answer: 'Benim cevabım',
      }),
      await client.post(`/api/events/${mine.id}/sponsors`, { name: 'Benim Sponsorum' }),
    ];

    expect(
      (await client.patch(`/api/events/${mine.id}/faqs/${faq.body.id}`, { answer: 'Ele geçirildi' })).status,
    ).toBe(404);
    expect((await client.delete(`/api/events/${mine.id}/faqs/${faq.body.id}`)).status).toBe(404);
    expect(
      (await client.patch(`/api/events/${mine.id}/sponsors/${sponsor.body.id}`, { name: 'Ele Geçirildi' }))
        .status,
    ).toBe(404);
    expect((await client.delete(`/api/events/${mine.id}/sponsors/${sponsor.body.id}`)).status).toBe(404);
    // Sıralama listesine başkasının kimliği karıştırılamaz.
    expect(
      (await client.put(`/api/events/${mine.id}/faqs/order`, { ids: [myFaq.body.id, faq.body.id] })).status,
    ).toBe(409);
    expect(
      (
        await client.put(`/api/events/${mine.id}/sponsors/order`, {
          ids: [mySponsor.body.id, sponsor.body.id],
        })
      ).status,
    ).toBe(409);

    expect((await t.db.select().from(faqs).where(eq(faqs.id, faq.body.id)))[0]?.answer).toBe(
      'Başkasının cevabı',
    );
    expect((await t.db.select().from(sponsors).where(eq(sponsors.id, sponsor.body.id)))[0]?.name).toBe(
      'Başkasının Sponsoru',
    );
    // Başkasının kaydı ne listede ne de herkese açık sayfada görünür.
    expect(
      (await client.get(`/api/events/${mine.id}/faqs`)).body.map((row: { id: string }) => row.id),
    ).toEqual([myFaq.body.id]);
  });
});

describe('önceki etkinlikten kopyalama', () => {
  it('ayarları, kontenjanları, temayı, SSS ve sponsorları alır; tarihleri ve aşamaları almaz', async () => {
    const source = await readyEvent();
    const settingsPatch = await source.client.patch(`/api/events/${source.event.id}/settings`, {
      evaluatorsPerApplication: 4,
      scoreThreshold: 55,
      allowedEmailDomains: ['ogr.ornek.edu.tr'],
      tieBreakers: ['gpa'],
      teamCount: 5,
      userStorageLimitMb: 700,
      selectionResultsAt: iso(11),
      lastWaitlistInviteAt: iso(12),
      lastResponseAt: iso(15),
      creativeInputDeadline: iso(18),
      juryResultsAt: iso(31),
      votingStartsAt: iso(30),
      votingEndsAt: iso(31),
    });
    expect(settingsPatch.status).toBe(204);
    await t.db.insert(categoryQuotas).values([
      { eventId: source.event.id, category: 'programmer', capacity: 12, waitlistCapacity: 6, occupied: 4 },
      { eventId: source.event.id, category: 'designer', capacity: 6, waitlistCapacity: 3, occupied: 2 },
    ]);
    const v1 = await source.client.post(`/api/events/${source.event.id}/themes`, {
      ...THEME,
      primary: '#0000aa',
      layout: 'poster',
    });
    await source.client.post(`/api/events/${source.event.id}/themes`, { ...THEME, primary: '#00aa00' });
    // Kaynakta en son sürüm değil, geçerli olan sürüm kopyalanır.
    await source.client.post(`/api/events/${source.event.id}/themes/${v1.body.id}/activate`);
    await source.client.post(`/api/events/${source.event.id}/faqs`, {
      question: 'Kopyalanan soru?',
      answer: 'Kopyalanan cevap',
    });
    await source.client.post(`/api/events/${source.event.id}/sponsors`, {
      name: 'Kopyalanan Sponsor',
      amountKurus: 750000,
      supportNote: 'Önceki yıl notu',
    });

    const admin = await t.signIn(await t.createUser({ isAdmin: true }));
    const slug = `kopya-${randomUUID()}`;
    await t.db
      .update(eventSettings)
      .set({ maxGameBuildBytes: 200 * 1024 * 1024 })
      .where(eq(eventSettings.eventId, source.event.id));
    const created = await admin.post('/api/events', {
      name: 'Gelecek Yıl Etkinliği',
      slug,
      year: '2028',
      copyFromEventId: source.event.id,
    });
    expect(created.status).toBe(201);
    const id: string = created.body.id;

    const copied = await settingsOf(id);
    expect(copied).toMatchObject({
      evaluatorsPerApplication: 4,
      scoreThreshold: 55,
      allowedEmailDomains: ['ogr.ornek.edu.tr'],
      tieBreakers: ['gpa'],
      teamCount: 5,
      userStorageLimitBytes: 700 * 1024 * 1024,
      maxGameBuildBytes: 50 * 1024 * 1024,
      selectionResultsAt: null,
      lastWaitlistInviteAt: null,
      lastResponseAt: null,
      creativeInputDeadline: null,
      juryResultsAt: null,
      votingStartsAt: null,
      votingEndsAt: null,
    });

    // Aşama tarihleri kopyalanmaz: yeni etkinlik takvimi boş açılır, yayınlanması için önce girilmeli.
    expect(await t.db.select().from(eventStages).where(eq(eventStages.eventId, id))).toHaveLength(0);

    const quotas = await t.db
      .select()
      .from(categoryQuotas)
      .where(eq(categoryQuotas.eventId, id))
      .orderBy(asc(categoryQuotas.category));
    expect(
      quotas.map((quota) => [quota.category, quota.capacity, quota.waitlistCapacity, quota.occupied]),
    ).toEqual([
      ['designer', 6, 3, 0],
      ['programmer', 12, 6, 0],
    ]);

    // Geçerli tema kopyalandı: yeni etkinlikte 1. sürüm olarak, kaynağın en son sürümü değil geçerli olanı.
    const newThemes = await t.db.select().from(themeVersions).where(eq(themeVersions.eventId, id));
    expect(newThemes).toHaveLength(1);
    expect([newThemes[0]?.version, newThemes[0]?.tokens]).toEqual([
      1,
      { ...THEME, primary: '#0000aa', layout: 'poster' },
    ]);
    expect(copied.activeThemeVersionId).toBe(newThemes[0]?.id);

    const newFaqs = await t.db.select().from(faqs).where(eq(faqs.eventId, id));
    expect(newFaqs.map((faq) => faq.question)).toEqual(['Kopyalanan soru?']);
    const newSponsors = await t.db.select().from(sponsors).where(eq(sponsors.eventId, id));
    expect(newSponsors.map((sponsor) => [sponsor.name, sponsor.amountKurus])).toEqual([
      ['Kopyalanan Sponsor', 750000],
    ]);

    // Kopya ayrı satırlardır: yenisini değiştirmek kaynağı etkilemez.
    const newOrganizer = await organizerOf(id);
    expect(
      (await newOrganizer.client.patch(`/api/events/${id}/settings`, { evaluatorsPerApplication: 2 })).status,
    ).toBe(204);
    expect(
      (
        await newOrganizer.client.patch(`/api/events/${id}/sponsors/${newSponsors[0]!.id}`, {
          name: 'Yeni Ad',
        })
      ).status,
    ).toBe(204);
    expect((await settingsOf(source.event.id)).evaluatorsPerApplication).toBe(4);
    expect((await t.db.select().from(sponsors).where(eq(sponsors.eventId, source.event.id)))[0]?.name).toBe(
      'Kopyalanan Sponsor',
    );
    expect(
      await t.db.select().from(eventStages).where(eq(eventStages.eventId, source.event.id)),
    ).toHaveLength(4);
    const [log] = await auditOf(id, 'event.created');
    expect(log?.details).toMatchObject({ copiedFrom: source.event.id });
  });

  it('kopyalanacak etkinlik yoksa 400, yalnızca yönetici etkinlik açabilir, aynı yıl serbest', async () => {
    const admin = await t.signIn(await t.createUser({ isAdmin: true }));
    const missing = await admin.post('/api/events', {
      name: 'Kopyasız Etkinlik',
      slug: `yok-${randomUUID()}`,
      year: 2029,
      copyFromEventId: randomUUID(),
    });
    expect(missing.status).toBe(400);
    expect(missing.body.error.fields.copyFromEventId).toBeDefined();

    // Sıralanamayacak kadar çok SSS'si olan etkinlik kopyalanmaz; sessizce kırpılmaz, hata döner.
    const crowded = await t.createEvent();
    await t.db.insert(faqs).values(
      Array.from({ length: 201 }, (_, index) => ({
        eventId: crowded.id,
        question: `Soru ${index}`,
        answer: 'Cevap',
        position: index,
      })),
    );
    const tooMany = await admin.post('/api/events', {
      name: 'Kalabalık Kopya',
      slug: `kalabalik-${randomUUID()}`,
      year: 2029,
      copyFromEventId: crowded.id,
    });
    expect([tooMany.status, tooMany.body.error.code]).toEqual([409, 'INVALID_STATE']);

    const { client } = await organizerOf((await t.createEvent()).id);
    expect(
      (
        await client.post('/api/events', {
          name: 'Yetkisiz Etkinlik',
          slug: `yetkisiz-${randomUUID()}`,
          year: 2029,
        })
      ).status,
    ).toBe(403);

    // Aynı yılda birden fazla etkinlik olabilir (kamp ve jam ayrı etkinlikler).
    const [first, second] = [
      await admin.post('/api/events', { name: 'Aynı Yıl Bir', slug: `ayni-bir-${randomUUID()}`, year: 2029 }),
      await admin.post('/api/events', {
        name: 'Aynı Yıl İki',
        slug: `ayni-iki-${randomUUID()}`,
        year: '2029',
        contactEmail: '',
      }),
    ];
    expect([first.status, second.status]).toEqual([201, 201]);
    // Kopyasız etkinlik varsayılanlarla açılır: tema 1. sürüm, iki kategori kontenjanı.
    expect(
      await t.db.select().from(themeVersions).where(eq(themeVersions.eventId, first.body.id)),
    ).toHaveLength(1);
    expect(
      await t.db.select().from(categoryQuotas).where(eq(categoryQuotas.eventId, first.body.id)),
    ).toHaveLength(2);
    expect(await t.db.select().from(eventRoles).where(eq(eventRoles.eventId, first.body.id))).toHaveLength(0);
  });
});

describe('veritabanı saati', () => {
  it('databaseNow gerçek bir Date döner; üç cevapta da ISO 8601 (UTC) olarak gider', async () => {
    const now = await databaseNow(t.db);
    expect(now).toBeInstanceOf(Date);
    expect(Math.abs(now.getTime() - Date.now())).toBeLessThan(60_000);

    const slug = `saat-${randomUUID()}`;
    const { event, client } = await readyEvent({ slug, status: 'published' });
    const frame = await client.get(`/api/events/${event.id}`);
    const overview = await client.get(`/api/events/${event.id}/settings-overview`);
    const site = await t.client().get(`/api/public/events/${slug}`);
    for (const response of [frame, overview, site]) {
      expect(response.status).toBe(200);
      expect(response.body.now).toMatch(ISO_INSTANT);
      // Metin gerçek bir anı gösterir ve geri çevrilince aynı kalır.
      expect(new Date(response.body.now).toISOString()).toBe(response.body.now);
    }
  });
});

describe('aynı etkinlikteki yazmalar sıraya girer', () => {
  /** Etkinlik satırı testte kilitli tutulur; istekler kilitte birikir, sonra birlikte devam eder. */
  async function holdEventLock<T>(
    eventId: string,
    expected: number,
    during: () => T,
    beforeRelease?: (tx: Tx) => Promise<void>,
  ) {
    let pending: T | undefined;
    await t.db.transaction(async (tx) => {
      await tx.select({ id: events.id }).from(events).where(eq(events.id, eventId)).for('no key update');
      pending = during();
      await waitForBlockedQueries(t.db, expected);
      await beforeRelease?.(tx);
    });
    return pending as T;
  }

  it('eğitim başlangıcı ile son yanıt tarihi aynı anda ters yönde değişirse biri reddedilir', async () => {
    const { event, client } = await readyEvent();
    // Eğitim 20. günde başlıyor, son yanıt 14. günde.
    expect(
      (
        await client.patch(`/api/events/${event.id}/settings`, {
          lastWaitlistInviteAt: iso(12),
          lastResponseAt: iso(14),
        })
      ).status,
    ).toBe(204);

    // Eğitimi 16. güne çekmek eski son yanıta (14) göre geçerli; son yanıtı 18. güne almak eski eğitime (20) göre geçerli.
    // İkisi birlikte geçerli değil: 18 >= 16. İkisi de eski değere bakarsa ikisi de kaydedilirdi.
    const responses = await holdEventLock(event.id, 2, () =>
      Promise.all([
        client.put(`/api/events/${event.id}/stages`, {
          ...stages(),
          training: { startsAt: iso(16), endsAt: iso(27) },
        }),
        client.patch(`/api/events/${event.id}/settings`, { lastResponseAt: iso(18) }),
      ]),
    );
    const statuses = responses.map((response) => response.status);
    expect(statuses.filter((status) => status === 204)).toHaveLength(1);
    expect(statuses.find((status) => status !== 204)).toBeGreaterThanOrEqual(400);

    const [training] = await t.db
      .select()
      .from(eventStages)
      .where(and(eq(eventStages.eventId, event.id), eq(eventStages.stage, 'training')));
    const settings = await settingsOf(event.id);
    expect(settings.lastResponseAt!.getTime()).toBeLessThan(training!.startsAt.getTime());
  });

  const writes: [
    string,
    (eventId: string, ids: { faq: string; sponsor: string }) => [string, string, unknown],
  ][] = [
    [
      'ad ve kural değişikliği',
      (id) => ['PATCH', `/api/events/${id}`, { name: 'Arşivde Değişen Ad', rules: 'Yeni kural' }],
    ],
    ['takvim', (id) => ['PUT', `/api/events/${id}/stages`, stages(100)]],
    [
      'kontenjan',
      (id) => [
        'PUT',
        `/api/events/${id}/quotas/programmer`,
        { capacity: 5, waitlistCapacity: 1, reason: 'Arşivde deneme' },
      ],
    ],
    ['kurallar', (id) => ['PATCH', `/api/events/${id}/settings`, { teamCount: 3 }]],
    ['yeni tema', (id) => ['POST', `/api/events/${id}/themes`, THEME]],
    ['SSS ekleme', (id) => ['POST', `/api/events/${id}/faqs`, { question: 'Geç soru?', answer: 'Cevap' }]],
    ['SSS güncelleme', (id, ids) => ['PATCH', `/api/events/${id}/faqs/${ids.faq}`, { answer: 'Geç cevap' }]],
    ['SSS silme', (id, ids) => ['DELETE', `/api/events/${id}/faqs/${ids.faq}`, undefined]],
    ['SSS sıralama', (id, ids) => ['PUT', `/api/events/${id}/faqs/order`, { ids: [ids.faq] }]],
    ['sponsor ekleme', (id) => ['POST', `/api/events/${id}/sponsors`, { name: 'Geç Sponsor' }]],
    [
      'sponsor güncelleme',
      (id, ids) => ['PATCH', `/api/events/${id}/sponsors/${ids.sponsor}`, { name: 'Geç Ad' }],
    ],
    ['sponsor silme', (id, ids) => ['DELETE', `/api/events/${id}/sponsors/${ids.sponsor}`, undefined]],
    ['sponsor sıralama', (id, ids) => ['PUT', `/api/events/${id}/sponsors/order`, { ids: [ids.sponsor] }]],
    [
      'ekip daveti',
      (id) => [
        'POST',
        `/api/events/${id}/staff`,
        { email: 'gec@ornek.test', name: 'Geç Kalan', role: 'jury' },
      ],
    ],
  ];

  it.each(writes)(
    'arşivleme kilitte bekleyen isteğin önüne geçerse (%s) kayıt değişmez',
    async (_name, build) => {
      const { event, client } = await readyEvent({ status: 'published' });
      const faq = await client.post(`/api/events/${event.id}/faqs`, {
        question: 'İlk soru?',
        answer: 'İlk cevap',
      });
      const sponsor = await client.post(`/api/events/${event.id}/sponsors`, { name: 'İlk Sponsor' });
      const [method, path, body] = build(event.id, { faq: faq.body.id, sponsor: sponsor.body.id });
      const snapshot = async () => ({
        event: (await t.db.select().from(events).where(eq(events.id, event.id)))[0]!,
        others: [
          await t.db
            .select()
            .from(eventStages)
            .where(eq(eventStages.eventId, event.id))
            .orderBy(asc(eventStages.stage)),
          await t.db
            .select()
            .from(categoryQuotas)
            .where(eq(categoryQuotas.eventId, event.id))
            .orderBy(asc(categoryQuotas.category)),
          await t.db.select().from(eventSettings).where(eq(eventSettings.eventId, event.id)),
          await t.db.select().from(themeVersions).where(eq(themeVersions.eventId, event.id)),
          await t.db.select().from(faqs).where(eq(faqs.eventId, event.id)),
          await t.db.select().from(sponsors).where(eq(sponsors.eventId, event.id)),
          await t.db.select().from(eventRoles).where(eq(eventRoles.eventId, event.id)),
        ],
      });
      const before = await snapshot();

      // İstek erişim kapısından "yayında" diye geçti, etkinlik kilidinde bekliyor; o arada arşivleme yazıldı.
      const response = await holdEventLock(
        event.id,
        1,
        () => client.request(method, path, body),
        async (tx) => {
          await tx
            .update(events)
            .set({ status: 'archived', archivedAt: new Date() })
            .where(eq(events.id, event.id));
        },
      );
      expect([response.status, response.body.error.code]).toEqual([409, 'INVALID_STATE']);

      // İstek hiçbir şey yazmadı: etkinlik satırında yalnızca testin kendi yazdığı durum ve arşiv zamanı farklı.
      const after = await snapshot();
      expect(after.others).toEqual(before.others);
      // updatedAt de hariç: veritabanındaki tetikleyici testin kendi güncellemesinde onu da yeniler.
      const withoutArchive = (row: typeof before.event) => ({
        ...row,
        status: null,
        archivedAt: null,
        updatedAt: null,
      });
      expect(withoutArchive(after.event)).toEqual(withoutArchive(before.event));
      expect(after.event.name).toBe('Test Etkinliği');
    },
  );
});

describe('arşivlenen etkinliğin herkese açık sayfası', () => {
  it('arşivleme anındaki hali saklanır; içerik değişse de sayfa değişmez, kişi adları kayda girmez ve canlı okunur', async () => {
    const slug = `arsiv-sayfa-${randomUUID()}`;
    const {
      event,
      client,
      user: organizer,
    } = await readyEvent({ slug, status: 'published', description: 'Arşivlenecek tanıtım' });
    await rename(organizer.id, 'Eski Organizatör');
    const juror = await t.createUser();
    await rename(juror.id, 'Eski Jüri');
    await t.grant(juror.id, event.id, 'jury');
    await client.post(`/api/events/${event.id}/faqs`, { question: 'Ücretli mi?', answer: 'Hayır.' });
    await client.post(`/api/events/${event.id}/sponsors`, {
      name: 'Örnek Teknoloji',
      websiteUrl: 'https://ornek.test',
      amountKurus: 987654,
      supportNote: 'GİZLİ-NOT-DEĞERİ',
    });
    await client.post(`/api/events/${event.id}/themes`, THEME);

    const anonymous = t.client();
    // Yayındayken sayfa canlı veriden gelir: ad değişince hemen görünür.
    await rename(juror.id, 'Jüri Adı Değişti');
    const live = await anonymous.get(`/api/public/events/${slug}`);
    expect(live.body.people.map((person: { name: string }) => person.name)).toEqual([
      'Eski Organizatör',
      'Jüri Adı Değişti',
    ]);
    await rename(juror.id, 'Eski Jüri');

    expect(
      (await client.post(`/api/events/${event.id}/archive`, { reason: 'Etkinlik tamamlandı' })).status,
    ).toBe(204);

    // Anlık görüntü aynı transaction'da yazıldı; yalnızca izinli alanlar var.
    const archives = await t.db.select().from(eventArchives).where(eq(eventArchives.eventId, event.id));
    expect(archives).toHaveLength(1);
    expect([archives[0]?.version, archives[0]?.createdBy]).toEqual([1, organizer.id]);
    const stored = JSON.stringify(archives[0]?.snapshot);
    for (const secret of [
      'GİZLİ-NOT-DEĞERİ',
      '987654',
      'amountKurus',
      'supportNote',
      organizer.email,
      juror.email,
      event.id,
      // Kişi adları değişmez kayda girmez (kişisel veri); arşiv sayfasında canlı, etkin hesap süzgeciyle okunur.
      'Eski Organizatör',
      'Eski Jüri',
    ]) {
      expect(stored, secret).not.toContain(secret);
    }
    expect(Object.keys(archives[0]!.snapshot as object)).not.toContain('now');

    const page = (body: Record<string, unknown>) => ({ ...body, now: null, status: null });
    const archivedView = await anonymous.get(`/api/public/events/${slug}`);
    expect(archivedView.body.status).toBe('archived');
    expect(archivedView.body.now).toMatch(ISO_INSTANT);
    // Canlı sayfayla arşiv sayfası yalnızca durum ve şimdiki zamanda ayrılır; ekip adları arşivleme anındaki gibi.
    expect(page(archivedView.body)).toEqual(page({ ...live.body, people: archivedView.body.people }));
    expect(archivedView.body.people).toEqual([
      { name: 'Eski Organizatör', role: 'organizer' },
      { name: 'Eski Jüri', role: 'jury' },
    ]);

    // Arşivden sonra içerik doğrudan veritabanında bozulur: sayfa aynı kalır. Ekip listesi canlıdır: ad değişikliği
    // görünür, pasifleştirilen hesabın adı arşiv sayfasından da kalkar.
    await rename(organizer.id, 'Yeni Organizatör Adı');
    await t.db.update(users).set({ status: 'disabled' }).where(eq(users.id, juror.id));
    await t.db.update(faqs).set({ answer: 'Sonradan değişti' }).where(eq(faqs.eventId, event.id));
    await t.db.update(sponsors).set({ name: 'Sonradan Değişti' }).where(eq(sponsors.eventId, event.id));
    await t.db.update(events).set({ description: 'Sonradan değişti' }).where(eq(events.id, event.id));
    const later = await anonymous.get(`/api/public/events/${slug}`);
    expect({ ...page(later.body), people: null }).toEqual({ ...page(archivedView.body), people: null });
    expect(later.body.people).toEqual([{ name: 'Yeni Organizatör Adı', role: 'organizer' }]);
    expect(later.body.description).toBe('Arşivlenecek tanıtım');
    expect(later.body.faqs).toEqual([{ question: 'Ücretli mi?', answer: 'Hayır.' }]);

    // Stil dosyası yalnızca temayı ister: arşivde o da anlık görüntüden gelir.
    const theme = await anonymous.get(`/api/public/events/${slug}/theme`);
    expect([theme.status, theme.body]).toEqual([200, later.body.theme]);
    expect((await anonymous.get(`/api/public/events/yok-${randomUUID()}/theme`)).status).toBe(404);

    // Organizatör ön izlemesi canlı veridir.
    const preview = await client.get(`/api/events/${event.id}/preview`);
    expect(preview.body.people.map((person: { name: string }) => person.name)).toContain(
      'Yeni Organizatör Adı',
    );
  });
});

describe('kimlikler büyük harfle de çalışır', () => {
  it('büyük harfli UUID ile sıralama ve tema görseli seçimi kabul edilir; aynı kayıt iki biçimde yazılırsa reddedilir', async () => {
    const event = await t.createEvent();
    const { user, client } = await organizerOf(event.id);

    const first = await client.post(`/api/events/${event.id}/faqs`, {
      question: 'Birinci soru?',
      answer: 'Evet',
    });
    const second = await client.post(`/api/events/${event.id}/faqs`, {
      question: 'İkinci soru?',
      answer: 'Evet',
    });
    const upper = (id: string) => id.toUpperCase();
    expect(
      (
        await client.put(`/api/events/${event.id}/faqs/order`, {
          ids: [upper(second.body.id), first.body.id],
        })
      ).status,
    ).toBe(204);
    const names = async () =>
      (await client.get(`/api/events/${event.id}/faqs`)).body.map(
        (faq: { question: string }) => faq.question,
      );
    expect(await names()).toEqual(['İkinci soru?', 'Birinci soru?']);
    // Aynı kayıt hem büyük hem küçük harfle yazılırsa tekrar sayılır: sıra bozulmaz.
    const duplicate = await client.put(`/api/events/${event.id}/faqs/order`, {
      ids: [upper(first.body.id), first.body.id],
    });
    expect([duplicate.status, duplicate.body.error.code]).toEqual([409, 'INVALID_STATE']);
    expect(await names()).toEqual(['İkinci soru?', 'Birinci soru?']);

    const sponsorIds: string[] = [];
    for (const name of ['Birinci Sponsor', 'İkinci Sponsor']) {
      sponsorIds.push((await client.post(`/api/events/${event.id}/sponsors`, { name })).body.id);
    }
    expect(
      (await client.put(`/api/events/${event.id}/sponsors/order`, { ids: sponsorIds.reverse().map(upper) }))
        .status,
    ).toBe(204);
    expect(
      (await client.get(`/api/events/${event.id}/sponsors`)).body.map(
        (sponsor: { name: string }) => sponsor.name,
      ),
    ).toEqual(['İkinci Sponsor', 'Birinci Sponsor']);

    const imageId = randomUUID();
    await t.db.insert(files).values({
      id: imageId,
      eventId: event.id,
      ownerId: user.id,
      purpose: 'theme_image',
      area: 'public',
      status: 'clean',
      originalName: 'logo.png',
      storageKey: `test/${imageId}`,
      mimeType: 'image/png',
      sizeBytes: 1000,
      sha256: 'a'.repeat(64),
      receivedAt: new Date(),
    });
    const created = await client.post(`/api/events/${event.id}/themes`, {
      ...THEME,
      logoFileId: upper(imageId),
    });
    expect(created.status).toBe(201);
    const [row] = await t.db.select().from(themeVersions).where(eq(themeVersions.id, created.body.id));
    expect(row?.logoFileId).toBe(imageId);
  });
});

describe('SSS ve sponsor sayısı sıralama sınırını aşamaz', () => {
  it('200. kayıttan sonra yenisi anlaşılır hatayla reddedilir; 200 kayıt hâlâ sıralanabilir', async () => {
    const event = await t.createEvent();
    const { client } = await organizerOf(event.id);
    const rows = (count: number) =>
      Array.from({ length: count }, (_, position) => ({ eventId: event.id, position }));
    await t.db
      .insert(faqs)
      .values(rows(200).map((row) => ({ ...row, question: `Soru ${row.position}?`, answer: 'Cevap' })));
    await t.db.insert(sponsors).values(rows(200).map((row) => ({ ...row, name: `Sponsor ${row.position}` })));

    const faq = await client.post(`/api/events/${event.id}/faqs`, {
      question: 'Fazla soru?',
      answer: 'Cevap',
    });
    expect([faq.status, faq.body.error.code]).toEqual([409, 'INVALID_STATE']);
    expect(faq.body.error.message).toContain('200');
    const sponsor = await client.post(`/api/events/${event.id}/sponsors`, { name: 'Fazla Sponsor' });
    expect([sponsor.status, sponsor.body.error.code]).toEqual([409, 'INVALID_STATE']);
    expect(sponsor.body.error.message).toContain('200');
    expect(await t.db.select().from(faqs).where(eq(faqs.eventId, event.id))).toHaveLength(200);
    expect(await t.db.select().from(sponsors).where(eq(sponsors.eventId, event.id))).toHaveLength(200);

    // Sınırdaki 200 kayıt hâlâ yeniden sıralanabilir: ekleme sınırı sıralama sınırıyla aynı.
    for (const kind of ['faqs', 'sponsors']) {
      const list = (await client.get(`/api/events/${event.id}/${kind}`)).body as { id: string }[];
      expect(list).toHaveLength(200);
      const reversed = list.map((item) => item.id).reverse();
      expect((await client.put(`/api/events/${event.id}/${kind}/order`, { ids: reversed })).status).toBe(204);
      expect(((await client.get(`/api/events/${event.id}/${kind}`)).body as { id: string }[])[0]?.id).toBe(
        reversed[0],
      );
    }

    // Biri silinince yeniden yer açılır.
    const [first] = (await client.get(`/api/events/${event.id}/faqs`)).body as { id: string }[];
    expect((await client.delete(`/api/events/${event.id}/faqs/${first!.id}`)).status).toBe(204);
    expect(
      (await client.post(`/api/events/${event.id}/faqs`, { question: 'Sığan soru?', answer: 'Cevap' }))
        .status,
    ).toBe(201);
  });
});
