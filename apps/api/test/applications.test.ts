import { CONSENT } from '@gamejam/shared';
import { and, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  applications,
  applicationStatusHistory,
  auditLogs,
  criteriaSets,
  emailDeliveries,
  eventSettings,
  files,
  formFields,
  formVersions,
  selectionLists,
  users,
} from '../src/db/schema/index.js';
import { MailProcessor } from '../src/modules/mail/mail.processor.js';
import { createTestApp, type TestApp, waitForBlockedQueries } from './support/app.js';
import {
  applicant,
  applicationOf,
  type Campus,
  createCampus,
  DOMAIN,
  draftBody,
  openEvent,
  organizer,
  PDF,
  scan,
  setWindow,
  submitOf,
  waitUntilPast,
} from './support/applicants.js';

let t: TestApp;
let campus: Campus;
beforeAll(async () => {
  t = await createTestApp();
  campus = await createCampus(t);
});
afterAll(() => t.close());

const baseOf = (eventId: string) => `/api/applicant/events/${eventId}/application`;

type Who = Awaited<ReturnType<typeof applicant>>;

/** Taslağı doldurur, transkripti yükleyip taratır ve gönderir. */
async function apply(eventId: string, who?: Who, overrides: Record<string, unknown> = {}) {
  const me = who ?? (await applicant(t));
  const base = baseOf(eventId);
  const saved = await me.client.patch(base, draftBody(campus, overrides));
  expect([saved.status, saved.body?.error?.code]).toEqual([200, undefined]);
  const upload = await me.client.upload(`${base}/transcript`, { name: 'transkript.pdf', content: PDF });
  expect(upload.status).toBe(201);
  await scan(t, upload.body.transcript.id);
  const submit = await submitOf(me.client, base);
  expect([submit.status, submit.body?.error]).toEqual([200, undefined]);
  return { ...me, base, fileId: upload.body.transcript.id as string };
}

/** Kuyruktaki e-postaları gönderir (worker'ın yaptığı gibi). */
async function deliverMail() {
  const queued = await t.db
    .select({ id: emailDeliveries.id })
    .from(emailDeliveries)
    .where(eq(emailDeliveries.status, 'queued'));
  for (const { id } of queued) await t.app.get(MailProcessor).process({ deliveryId: id }, { isLast: false });
}

const deliveriesTo = (email: string, template: string) =>
  t.db
    .select()
    .from(emailDeliveries)
    .where(and(eq(emailDeliveries.toEmail, email), eq(emailDeliveries.templateKey, template)));

async function publishResults(eventId: string) {
  const [set] = await t.db
    .insert(criteriaSets)
    .values({ eventId, kind: 'selection', version: 1, status: 'active' })
    .returning();
  const creator = await t.createUser();
  await t.db.insert(selectionLists).values({
    eventId,
    version: 1,
    status: 'final',
    criteriaSetId: set!.id,
    createdBy: creator.id,
    finalizedBy: creator.id,
    finalizedAt: new Date(),
    publishedAt: new Date(),
  });
}

/** Seçim modülünün yaptığı gibi: doğrulanmış başvuru değerlendirmeden sonuca geçer. */
const setResult = (
  eventId: string,
  who: Who & { fileId: string },
  status: 'selected' | 'waitlisted' | 'rejected',
) =>
  t.db
    .update(applications)
    .set({ status, studentVerifiedAt: new Date(), verifiedFileId: who.fileId })
    .where(and(eq(applications.eventId, eventId), eq(applications.applicantId, who.user.id)));

async function addForm(
  eventId: string,
  version: number,
  fields: {
    key: string;
    label: string;
    type: 'select' | 'short_text' | 'long_text';
    required: boolean;
    options?: string[];
  }[],
) {
  await t.db.update(formVersions).set({ isActive: false }).where(eq(formVersions.eventId, eventId));
  const [form] = await t.db.insert(formVersions).values({ eventId, version, isActive: true }).returning();
  await t.db
    .insert(formFields)
    .values(fields.map((field, position) => ({ eventId, formVersionId: form!.id, position, ...field })));
  return form!;
}

describe('başvuru girişi (parolasız bağlantı)', () => {
  const requestLink = (eventId: string, email: string) =>
    t.client().post('/api/applicant/sign-in-link', { eventId, email });

  it('hesabı olmayana başvuru hesabı açılır; e-postadaki bağlantı oturum başlatır ve bir kez çalışır', async () => {
    const event = await openEvent(t);
    const email = `yeni-${event.id.slice(0, 8)}@${DOMAIN}`;
    const response = await requestLink(event.id, email.toUpperCase());
    expect([response.status, response.body]).toEqual([202, undefined]);

    const [user] = await t.db.select().from(users).where(eq(users.email, email));
    expect(user).toMatchObject({ status: 'pending', name: '', emailVerified: false });

    await deliverMail();
    const [mail] = t.mail.sent.filter((sent) => sent.to === email);
    const token = /\/basvuru\/giris#([\w-]+)/.exec(mail!.text)?.[1];
    expect(token).toBeTruthy();

    const client = t.client();
    expect((await client.post('/api/auth/sign-in/applicant', { token })).status).toBe(200);
    const me = await client.get('/api/me');
    expect(me.body).toMatchObject({ email, scope: 'applicant', roles: [] });
    expect((await t.db.select().from(users).where(eq(users.email, email)))[0]?.emailVerified).toBe(true);

    const again = await t.client().post('/api/auth/sign-in/applicant', { token });
    expect([again.status, again.body.code]).toEqual([400, 'TOKEN_INVALID']);
  });

  it('aynı dakika içinde art arda istenen bağlantı tek e-posta olur', async () => {
    const event = await openEvent(t);
    const email = `tekrar-${event.id.slice(0, 8)}@${DOMAIN}`;
    const minute = () => Math.floor(Date.now() / 60_000);
    const before = minute();
    await requestLink(event.id, email);
    await requestLink(event.id, email);
    if (minute() === before) expect(await deliveriesTo(email, 'applicant_sign_in')).toHaveLength(1);
  });

  it('izinsiz alan adına hata verilmez ama hesap da açılmaz, e-posta da gitmez; cevap izinli adresle aynıdır', async () => {
    const event = await openEvent(t);
    const outsider = `aday-${event.id.slice(0, 8)}@baska-okul.test`;
    const wrong = await requestLink(event.id, outsider);
    const right = await requestLink(event.id, `aday-${event.id.slice(0, 8)}@${DOMAIN}`);
    // Cevap adresin kurala uyup uymadığını ele vermez: başvurusu olan biri alan adı kalktığında farkı ayırt edebilirdi.
    expect([wrong.status, wrong.body]).toEqual([right.status, right.body]);
    expect([wrong.status, wrong.body]).toEqual([202, undefined]);
    expect(await t.db.select().from(users).where(eq(users.email, outsider))).toHaveLength(0);
    expect(await deliveriesTo(outsider, 'applicant_sign_in')).toHaveLength(0);

    const draft = await openEvent(t, { status: 'draft' });
    expect((await requestLink(draft.id, `aday@${DOMAIN}`)).status).toBe(404);
    expect((await requestLink('00000000-0000-4000-8000-000000000000', `aday@${DOMAIN}`)).status).toBe(404);
  });

  it('alan adı listesi boşsa kısıtlama yoktur: her adrese bağlantı gider ve hesap açılır', async () => {
    const event = await openEvent(t, { domains: [] });
    const email = `serbest-${event.id.slice(0, 8)}@baska-okul.test`;
    const response = await requestLink(event.id, email);
    expect([response.status, response.body]).toEqual([202, undefined]);
    expect(await deliveriesTo(email, 'applicant_sign_in')).toHaveLength(1);
    expect((await t.db.select().from(users).where(eq(users.email, email)))[0]).toMatchObject({
      status: 'pending',
    });
  });

  it('alan adı sonradan listeden çıkarılsa da başvurusu olan kişi bağlantı alır; başkası alamaz, cevap aynıdır', async () => {
    const event = await openEvent(t);
    const owner = await applicant(t);
    expect((await owner.client.patch(baseOf(event.id), draftBody(campus))).status).toBe(200);
    // Organizatör alan adını listeden çıkarır (başka bir alan adı koyar), başvuru süresi de devam ediyor.
    await t.db
      .update(eventSettings)
      .set({ allowedEmailDomains: ['yeni-okul.test'] })
      .where(eq(eventSettings.eventId, event.id));

    const stranger = `yabanci-${event.id.slice(0, 8)}@${DOMAIN}`;
    const responses = [await requestLink(event.id, owner.user.email), await requestLink(event.id, stranger)];
    for (const response of responses) expect([response.status, response.body]).toEqual([202, undefined]);
    expect(await deliveriesTo(owner.user.email, 'applicant_sign_in')).toHaveLength(1);
    expect(await deliveriesTo(stranger, 'applicant_sign_in')).toHaveLength(0);
    expect(await t.db.select().from(users).where(eq(users.email, stranger))).toHaveLength(0);

    // Yeni alan adına uyan biri ise yeni başvuru için bağlantı alır.
    const newcomer = `yeni-${event.id.slice(0, 8)}@yeni-okul.test`;
    await requestLink(event.id, newcomer);
    expect(await deliveriesTo(newcomer, 'applicant_sign_in')).toHaveLength(1);
  });

  it('pasif hesaba e-posta gitmez ama cevap hesap olsa da olmasa da aynıdır', async () => {
    const event = await openEvent(t);
    const disabled = await t.createUser({
      status: 'disabled',
      email: `pasif-${event.id.slice(0, 8)}@${DOMAIN}`,
    });
    const fresh = `taze-${event.id.slice(0, 8)}@${DOMAIN}`;
    const responses = [await requestLink(event.id, disabled.email), await requestLink(event.id, fresh)];
    for (const response of responses) expect([response.status, response.body]).toEqual([202, undefined]);
    expect(await deliveriesTo(disabled.email, 'applicant_sign_in')).toHaveLength(0);
    expect(await deliveriesTo(fresh, 'applicant_sign_in')).toHaveLength(1);
  });

  it('başvuru kapandıktan sonra bağlantı yalnızca başvurusu olana gider; yeni hesap açılmaz, cevap aynıdır', async () => {
    const event = await openEvent(t);
    const owner = await applicant(t);
    expect((await owner.client.patch(baseOf(event.id), draftBody(campus))).status).toBe(200);
    await setWindow(t, event.id, 'closed');

    const stranger = `yabanci-${event.id.slice(0, 8)}@${DOMAIN}`;
    const responses = [await requestLink(event.id, owner.user.email), await requestLink(event.id, stranger)];
    for (const response of responses) expect([response.status, response.body]).toEqual([202, undefined]);
    expect(await deliveriesTo(owner.user.email, 'applicant_sign_in')).toHaveLength(1);
    expect(await deliveriesTo(stranger, 'applicant_sign_in')).toHaveLength(0);
    expect(await t.db.select().from(users).where(eq(users.email, stranger))).toHaveLength(0);
  });

  it('etkinlik listesinde açık ve yeni kapanan görünür; alan adı listesi boş etkinlik de görünür; yaklaşan ve taslak görünmez', async () => {
    const open = await openEvent(t);
    const closed = await openEvent(t, { window: 'closed' });
    const unrestricted = await openEvent(t, { domains: [] });
    const hidden = [
      await openEvent(t, { window: 'upcoming' }),
      await openEvent(t, { status: 'draft' }),
      await openEvent(t, { status: 'archived' }),
      await openEvent(t, { window: 'none' }),
    ];
    const response = await t.client().get('/api/applicant/open-events');
    expect(response.status).toBe(200);
    const states = Object.fromEntries(
      response.body.map((event: { id: string; state: string }) => [event.id, event.state]),
    );
    expect(states[open.id]).toBe('open');
    expect(states[closed.id]).toBe('closed');
    // Boş alan adı listesi "kısıtlama yok" demektir: etkinlik listede, adres kısıtı da boş.
    expect(states[unrestricted.id]).toBe('open');
    expect(response.body.find((event: { id: string }) => event.id === unrestricted.id).emailDomains).toEqual(
      [],
    );
    for (const { id } of hidden) expect(states[id]).toBeUndefined();
    const item = response.body.find((event: { id: string }) => event.id === open.id);
    expect(Object.keys(item).sort()).toEqual(
      ['emailDomains', 'endsAt', 'id', 'name', 'slug', 'state', 'year'].sort(),
    );
  });
});

describe('kabul testi 01: mükerrer başvuru', () => {
  it('aynı kişinin aynı anda gelen iki isteği tek başvuru üretir (ikinci istek ilkini bekler)', async () => {
    const event = await openEvent(t);
    const who = await applicant(t);

    // İlk işlem başvuru satırını yazdı ama henüz bitirmedi; gelen istek aynı satırı yazmaya çalışırken bekler.
    let release!: () => void;
    let inserted!: () => void;
    const released = new Promise<void>((resolve) => (release = resolve));
    const insertedSignal = new Promise<void>((resolve) => (inserted = resolve));
    const holder = t.db.transaction(async (tx) => {
      await tx
        .insert(applications)
        .values({ eventId: event.id, applicantId: who.user.id, email: who.user.email });
      inserted();
      await released;
    });
    await insertedSignal;
    const pending = who.client.patch(baseOf(event.id), { fullName: 'Ece Örnek' });
    await waitForBlockedQueries(t.db, 1);
    release();
    await holder;

    const response = await pending;
    expect(response.status).toBe(200);
    const rows = await t.db.select().from(applications).where(eq(applications.eventId, event.id));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ fullName: 'Ece Örnek', status: 'draft' });
  });

  it('iki istek gerçekten aynı anda gelince de tek kayıt oluşur ve ikisi de kaydedilir', async () => {
    const event = await openEvent(t);
    const who = await applicant(t);
    const responses = await Promise.all([
      who.client.patch(baseOf(event.id), { fullName: 'Ece Örnek' }),
      who.client.patch(baseOf(event.id), { phone: '0555 123 45 67' }),
      who.client.patch(baseOf(event.id), { classYear: 2 }),
    ]);
    expect(responses.map((response) => response.status)).toEqual([200, 200, 200]);
    const rows = await t.db.select().from(applications).where(eq(applications.eventId, event.id));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ fullName: 'Ece Örnek', phone: '05551234567', classYear: 2 });
    const created = await t.db
      .select()
      .from(auditLogs)
      .where(and(eq(auditLogs.eventId, event.id), eq(auditLogs.action, 'application.created')));
    expect(created).toHaveLength(1);
  });

  it('aynı öğrenci numarasıyla ikinci kişinin başvurusu reddedilir; yazılış biçimi fark etmez', async () => {
    const event = await openEvent(t);
    const first = await applicant(t);
    const second = await applicant(t);
    expect((await first.client.patch(baseOf(event.id), { studentNo: '2023-1370 9056' })).status).toBe(200);
    expect((await applicationOf(t, event.id, first.user.id))?.studentNo).toBe('202313709056');

    const response = await second.client.patch(baseOf(event.id), { studentNo: '202313709056' });
    expect([response.status, response.body.error.code]).toEqual([409, 'CONFLICT']);
    expect(response.body.error.fields.studentNo).toBeTruthy();
    expect(await applicationOf(t, event.id, second.user.id)).toBeUndefined();

    // Başka etkinlikte aynı numara serbesttir.
    const other = await openEvent(t);
    expect((await second.client.patch(baseOf(other.id), { studentNo: '202313709056' })).status).toBe(200);
  });
});

describe('taslak ve gönderim', () => {
  it('taslak kısmi kaydedilir, boş alan temizlenir, fakülte-bölüm tutarlılığı denetlenir', async () => {
    const event = await openEvent(t);
    const who = await applicant(t);
    const base = baseOf(event.id);
    expect((await who.client.patch(base, { fullName: 'Ece Örnek', gpa: '2,85' })).status).toBe(200);
    expect((await who.client.patch(base, { phone: '+90 (555) 123-45-67' })).status).toBe(200);
    expect(await applicationOf(t, event.id, who.user.id)).toMatchObject({
      fullName: 'Ece Örnek',
      gpa: 2.85,
      phone: '+905551234567',
    });
    expect((await who.client.patch(base, { fullName: '' })).status).toBe(200);
    expect((await applicationOf(t, event.id, who.user.id))?.fullName).toBeNull();

    const mismatch = await who.client.patch(base, {
      facultyId: campus.facultyId,
      departmentId: campus.otherDepartmentId,
    });
    expect([mismatch.status, mismatch.body.error.code]).toEqual([400, 'VALIDATION_FAILED']);
    expect(mismatch.body.error.fields.departmentId).toBeTruthy();
    const orphan = await who.client.patch(base, { departmentId: campus.departmentId });
    expect(orphan.body.error.fields.facultyId).toBeTruthy();

    expect(
      (await who.client.patch(base, { facultyId: campus.facultyId, departmentId: campus.departmentId }))
        .status,
    ).toBe(200);
    // Fakülte değişip bölüm gelmezse eski bölüm yeni fakülteye ait olamaz: temizlenir.
    expect((await who.client.patch(base, { facultyId: campus.otherFacultyId })).status).toBe(200);
    expect(await applicationOf(t, event.id, who.user.id)).toMatchObject({
      facultyId: campus.otherFacultyId,
      departmentId: null,
    });
  });

  it('eksik başvuru gönderilemez; hatalar kutu adlarıyla gelir ve hiçbir şey değişmez', async () => {
    const event = await openEvent(t);
    const who = await applicant(t);
    await who.client.patch(baseOf(event.id), { fullName: 'Ece Örnek' });
    const response = await submitOf(who.client, baseOf(event.id));
    expect([response.status, response.body.error.code]).toEqual([400, 'VALIDATION_FAILED']);
    expect(Object.keys(response.body.error.fields).sort()).toEqual(
      [
        'category',
        'classYear',
        'consentVersion',
        'departmentId',
        'facultyId',
        'gpa',
        'phone',
        'studentNo',
        'transcript',
      ].sort(),
    );
    expect((await applicationOf(t, event.id, who.user.id))?.status).toBe('draft');

    // Hiç başvurusu olmayan kişi de aynı hatayı alır ve geride boş kayıt kalmaz.
    const empty = await applicant(t);
    expect((await submitOf(empty.client, baseOf(event.id))).status).toBe(400);
    expect(await applicationOf(t, event.id, empty.user.id)).toBeUndefined();
  });

  it('gönderim: durum, geçmiş, denetim, alındı e-postası; ikinci gönderim ve onay sürümü eskiyse reddedilir', async () => {
    const event = await openEvent(t);
    const stale = await applicant(t);
    const rejected = await stale.client.patch(
      baseOf(event.id),
      draftBody(campus, { consentVersion: 'kvkk-eski' }),
    );
    expect([rejected.status, rejected.body.error.fields.consentVersion?.[0]]).toEqual([
      400,
      expect.stringContaining('güncellenmiş'),
    ]);

    const me = await apply(event.id);
    const app = (await applicationOf(t, event.id, me.user.id))!;
    expect(app).toMatchObject({ status: 'submitted', consentVersion: CONSENT.version });
    expect(app.submittedAt).not.toBeNull();
    expect(app.consentAt).not.toBeNull();
    expect(app.transcriptFileId).toBe(me.fileId);

    const history = await t.db
      .select()
      .from(applicationStatusHistory)
      .where(eq(applicationStatusHistory.applicationId, app.id));
    expect(history.map((row) => [row.fromStatus, row.toStatus, row.actorId])).toEqual([
      ['draft', 'submitted', me.user.id],
    ]);
    const actions = await t.db
      .select({ action: auditLogs.action })
      .from(auditLogs)
      .where(and(eq(auditLogs.eventId, event.id), eq(auditLogs.entityId, app.id)));
    expect(actions.map((row) => row.action).sort()).toEqual([
      'application.created',
      'application.submitted',
      'application.transcript_uploaded',
    ]);
    expect(await deliveriesTo(me.user.email, 'application_received')).toHaveLength(1);

    const second = await submitOf(me.client, me.base);
    expect([second.status, second.body.error.code]).toEqual([409, 'INVALID_STATE']);
    expect(await deliveriesTo(me.user.email, 'application_received')).toHaveLength(1);
  });

  it('e-postası doğrulanmamış kişi başvuru gönderemez', async () => {
    const event = await openEvent(t);
    const me = await applicant(t);
    await me.client.patch(baseOf(event.id), draftBody(campus));
    await me.client.upload(`${baseOf(event.id)}/transcript`, { name: 'transkript.pdf', content: PDF });
    await t.db.update(users).set({ emailVerified: false }).where(eq(users.id, me.user.id));
    const response = await submitOf(me.client, baseOf(event.id));
    expect([response.status, response.body.error.code]).toEqual([409, 'INVALID_STATE']);
    expect(response.body.error.message).toContain('doğrulanmadığı');
  });

  it('ek sorular denetlenir; form sürümü gönderilmiş başvuruya bağlı kalır, taslak etkin sürümü izler', async () => {
    const event = await openEvent(t);
    const v1 = await addForm(event.id, 1, [
      {
        key: 'oyun_motoru',
        label: 'Hangi oyun motoru?',
        type: 'select',
        required: true,
        options: ['Unity', 'Godot'],
      },
      { key: 'not_alani', label: 'Eklemek istediğin bir şey var mı?', type: 'short_text', required: false },
    ]);
    const me = await applicant(t);
    const base = baseOf(event.id);

    const wrong = await me.client.patch(base, {
      formVersionId: v1.id,
      extraAnswers: { oyun_motoru: 'Unreal' },
    });
    expect(wrong.body.error.fields['extraAnswers.oyun_motoru']).toBeTruthy();
    expect((await me.client.patch(base, draftBody(campus))).status).toBe(200);
    await me.client.upload(`${base}/transcript`, { name: 'transkript.pdf', content: PDF });

    const unanswered = await submitOf(me.client, base);
    expect(unanswered.body.error.fields['extraAnswers.oyun_motoru']).toEqual(['Bu soruyu yanıtla']);

    expect(
      (
        await me.client.patch(base, {
          formVersionId: v1.id,
          extraAnswers: { oyun_motoru: 'Unity', bilinmeyen: 'x' },
        })
      ).status,
    ).toBe(200);
    expect((await submitOf(me.client, base)).status).toBe(200);
    expect((await applicationOf(t, event.id, me.user.id))?.extraAnswers).toEqual({ oyun_motoru: 'Unity' });

    // Organizatör formu değiştirir: yeni sürüm etkin olur.
    const v2 = await addForm(event.id, 2, [
      { key: 'tecrube', label: 'Kaç yıldır kod yazıyorsun?', type: 'short_text', required: true },
    ]);
    const view = await me.client.get(base);
    expect(view.body.form.versionId).toBe(v1.id);
    expect(view.body.form.fields.map((field: { key: string }) => field.key)).toEqual([
      'oyun_motoru',
      'not_alani',
    ]);
    expect(
      (await me.client.patch(base, { formVersionId: v1.id, extraAnswers: { not_alani: 'Merhaba' } })).status,
    ).toBe(200);
    expect((await applicationOf(t, event.id, me.user.id))?.formVersionId).toBe(v1.id);

    const fresh = await applicant(t);
    const draftView = await fresh.client.get(base);
    expect(draftView.body.form.versionId).toBe(v2.id);
    expect(draftView.body.application).toBeNull();
    expect(draftView.body.status).toBeNull();
  });

  it('gönderilmiş başvuru güncellenir ama eksik bırakılamaz', async () => {
    const event = await openEvent(t);
    const me = await apply(event.id);
    expect((await me.client.patch(me.base, { motivation: 'Oyun yapmak istiyorum.' })).status).toBe(200);
    const blank = await me.client.patch(me.base, { fullName: '' });
    expect([blank.status, blank.body.error.fields.fullName]).toEqual([400, ['Bu alanı doldur']]);
    const noConsent = await me.client.patch(me.base, { consentVersion: '' });
    expect(noConsent.body.error.fields.consentVersion).toBeTruthy();
    expect(await applicationOf(t, event.id, me.user.id)).toMatchObject({
      status: 'submitted',
      fullName: 'Ece Örnek',
      motivation: 'Oyun yapmak istiyorum.',
    });
  });
});

describe('kabul testi 06: başkasının başvurusu ve transkripti görünmez', () => {
  it('B, A’nın başvurusunu da transkriptini de göremez', async () => {
    const event = await openEvent(t);
    const a = await apply(event.id);
    const b = await applicant(t);
    const applicationA = (await applicationOf(t, event.id, a.user.id))!;

    // Adres hep oturumdaki kişinin kendi başvurusunu verir: B'nin ekranında A'nın hiçbir şeyi yok.
    const view = await b.client.get(baseOf(event.id));
    expect(view.status).toBe(200);
    expect(view.body.application).toBeNull();
    expect(JSON.stringify(view.body)).not.toContain('Ece Örnek');
    expect((await b.client.get(`/api/files/${a.fileId}`)).status).toBe(404);
    expect((await a.client.get(`/api/files/${a.fileId}`)).status).toBe(200);
    // Başvuru oturumu hiçbir organizatör ucuna giremez.
    expect((await b.client.get(`/api/events/${event.id}/applications/${applicationA.id}`)).status).toBe(403);
    expect((await b.client.get(`/api/events/${event.id}/applications`)).status).toBe(403);
  });
});

describe('son tarih', () => {
  it('süre bitince gönderim, güncelleme ve transkript yükleme DEADLINE_PASSED verir (veritabanı saatiyle)', async () => {
    const event = await openEvent(t);
    const late = await applicant(t);
    const base = baseOf(event.id);
    await late.client.patch(base, draftBody(campus));
    await late.client.upload(`${base}/transcript`, { name: 'transkript.pdf', content: PDF });
    const done = await apply(event.id);
    const before = await t.db.select().from(files).where(eq(files.eventId, event.id));

    await setWindow(t, event.id, 'closed'); // endsAt = now() - 1 sn
    const attempts = [
      await submitOf(late.client, base),
      await late.client.patch(base, { fullName: 'Geç Kalan' }),
      await done.client.patch(base, { motivation: 'Son dakika' }),
      await done.client.upload(`${base}/transcript`, { name: 'yeni.pdf', content: PDF }),
    ];
    for (const response of attempts) {
      expect([response.status, response.body.error.code]).toEqual([409, 'DEADLINE_PASSED']);
    }
    expect((await applicationOf(t, event.id, late.user.id))?.status).toBe('draft');
    expect((await applicationOf(t, event.id, done.user.id))?.motivation).toBeNull();
    // Reddedilen yüklemenin dosya kaydı da diskteki içeriği de kalmaz.
    expect(await t.db.select().from(files).where(eq(files.eventId, event.id))).toHaveLength(before.length);
  });

  it('süre dolmadan sunucuya ulaşan dosya, işlem süre dolduktan sonra bitse de kabul edilir', async () => {
    const event = await openEvent(t);
    const me = await applicant(t);
    const base = baseOf(event.id);
    await me.client.patch(base, draftBody(campus));
    await t.db.execute(
      sql`update event_stages set ends_at = now() + interval '4 seconds' where event_id = ${event.id} and stage = 'application'`,
    );

    // Başvuru aşamasının satırı tutulur: yükleme dosyayı aldıktan sonra bu kilitte bekler.
    let release!: () => void;
    let locked!: () => void;
    const released = new Promise<void>((resolve) => (release = resolve));
    const lockedSignal = new Promise<void>((resolve) => (locked = resolve));
    const holder = t.db.transaction(async (tx) => {
      await tx.execute(
        sql`select 1 from event_stages where event_id = ${event.id} and stage = 'application' for update`,
      );
      locked();
      await released;
    });
    await lockedSignal;
    const upload = me.client.upload(`${base}/transcript`, { name: 'transkript.pdf', content: PDF });
    await waitForBlockedQueries(t.db, 1);
    await waitUntilPast(t, event.id);
    release();
    await holder;

    const response = await upload;
    expect([response.status, response.body?.error]).toEqual([201, undefined]);
    const [file] = await t.db.select().from(files).where(eq(files.id, response.body.transcript.id));
    const [{ passed }] = (
      await t.db.execute<{ passed: boolean }>(
        sql`select clock_timestamp() > ends_at as passed from event_stages where event_id = ${event.id} and stage = 'application'`,
      )
    ).rows as [{ passed: boolean }];
    expect(passed).toBe(true); // İşlem süre dolduktan sonra bitti...
    expect((await applicationOf(t, event.id, me.user.id))?.transcriptFileId).toBe(file!.id); // ...ama dosya kabul edildi.

    // Süre dolduktan sonra gelen yeni gönderim reddedilir.
    const late = await submitOf(me.client, base);
    expect(late.body.error.code).toBe('DEADLINE_PASSED');
  });

  it('henüz açılmamış başvuruya taslak açılmaz', async () => {
    const event = await openEvent(t, { window: 'upcoming' });
    const me = await applicant(t);
    const response = await me.client.patch(baseOf(event.id), { fullName: 'Ece Örnek' });
    expect([response.status, response.body.error.code]).toEqual([409, 'INVALID_STATE']);
    expect(response.body.error.message).toContain('açılıyor');
    expect(await applicationOf(t, event.id, me.user.id)).toBeUndefined();
    const view = await me.client.get(baseOf(event.id));
    expect([view.body.window.state, view.body.can.edit]).toEqual(['not_open', false]);
  });
});

describe('sonuç görünürlüğü', () => {
  it('sonuçlar açıklanmadan asil, yedek ve ret "değerlendiriliyor" görünür; açıklanınca gerçek durum gelir', async () => {
    const event = await openEvent(t);
    const selected = await apply(event.id);
    const waitlisted = await apply(event.id);
    const rejected = await apply(event.id);
    // Seçim modülünün yaptığı gibi: doğrulanmış başvuru değerlendirmeden sonuca geçer.
    for (const [who, status] of [
      [selected, 'selected'],
      [waitlisted, 'waitlisted'],
      [rejected, 'rejected'],
    ] as const) {
      await t.db
        .update(applications)
        .set({ status, studentVerifiedAt: new Date(), verifiedFileId: who.fileId })
        .where(and(eq(applications.eventId, event.id), eq(applications.applicantId, who.user.id)));
    }

    for (const who of [selected, waitlisted, rejected]) {
      const view = await who.client.get(who.base);
      expect(view.body.status).toBe('in_review');
      expect(JSON.stringify(view.body)).not.toMatch(/"(selected|waitlisted|rejected)"/);
      expect((await who.client.get('/api/applicant/overview')).body.applications[0].status).toBe('in_review');
      expect(view.body.can).toMatchObject({ edit: false, withdraw: true });
      // Kilitli başvuru değiştirilemez; hata mesajı sonucu ele vermez.
      const locked = await who.client.patch(who.base, { motivation: 'Sonradan' });
      expect([locked.status, locked.body.error.code]).toEqual([409, 'INVALID_STATE']);
      expect(locked.body.error.message).not.toMatch(/ret|yedek|asil|seçil/i);
    }

    // Reddedilen aday da "geri çekebilirsin" görür; geri çekme sonuca göre dallanmaz (aşağıdaki "geri çekme" bölümü).
    await publishResults(event.id);
    const shown = await Promise.all([selected, waitlisted, rejected].map((who) => who.client.get(who.base)));
    expect(shown.map((view) => view.body.status)).toEqual(['selected', 'waitlisted', 'rejected']);
    expect(shown.map((view) => view.body.can.withdraw)).toEqual([true, true, false]);
  });
});

describe('geri çekme', () => {
  it('gönderilmiş başvuru geri çekilir; geçmişe yazılır, sonrasında değiştirilemez', async () => {
    const event = await openEvent(t);
    const me = await apply(event.id);
    const response = await me.client.post(`${me.base}/withdraw`, { reason: 'Vazgeçtim' });
    expect([response.status, response.body]).toEqual([200, { status: 'withdrawn' }]);
    const app = (await applicationOf(t, event.id, me.user.id))!;
    expect(app.status).toBe('withdrawn');
    const history = await t.db
      .select()
      .from(applicationStatusHistory)
      .where(
        and(
          eq(applicationStatusHistory.applicationId, app.id),
          eq(applicationStatusHistory.toStatus, 'withdrawn'),
        ),
      );
    expect(history.map((row) => [row.fromStatus, row.reason])).toEqual([['submitted', 'Vazgeçtim']]);
    expect((await me.client.patch(me.base, { motivation: 'x' })).status).toBe(409);
    expect((await me.client.post(`${me.base}/withdraw`, {})).status).toBe(409);
    // Taslak da geri çekilebilir; son tarih geçmiş olsa bile.
    const draft = await applicant(t);
    await draft.client.patch(baseOf(event.id), { fullName: 'Ece Örnek' });
    await setWindow(t, event.id, 'closed');
    expect((await draft.client.post(`${baseOf(event.id)}/withdraw`, {})).status).toBe(200);
  });

  it('davet edilmiş aday bu yoldan çıkamaz, daveti reddetmeye yönlendirilir; başvurusu olmayan 404 alır', async () => {
    const event = await openEvent(t);
    const me = await apply(event.id);
    await t.db
      .update(applications)
      .set({ status: 'invited', studentVerifiedAt: new Date(), verifiedFileId: me.fileId })
      .where(and(eq(applications.eventId, event.id), eq(applications.applicantId, me.user.id)));
    const response = await me.client.post(`${me.base}/withdraw`, {});
    expect([response.status, response.body.error.code]).toEqual([409, 'INVALID_STATE']);
    expect(response.body.error.message).toContain('daveti reddet');
    expect((await applicationOf(t, event.id, me.user.id))?.status).toBe('invited');

    const nobody = await applicant(t);
    expect((await nobody.client.post(`${baseOf(event.id)}/withdraw`, {})).status).toBe(404);
  });
});

describe('etkinlik durumu', () => {
  it('arşivdeki etkinlikte hiçbir değişiklik yapılamaz ama başvuru okunur', async () => {
    const event = await openEvent(t);
    const me = await apply(event.id);
    const draft = await applicant(t);
    await draft.client.patch(baseOf(event.id), draftBody(campus));
    await t.db.execute(sql`update events set status = 'archived' where id = ${event.id}`);

    const writes = [
      await me.client.patch(me.base, { motivation: 'x' }),
      await submitOf(draft.client, baseOf(event.id)),
      await me.client.upload(`${me.base}/transcript`, { name: 'yeni.pdf', content: PDF }),
      await me.client.post(`${me.base}/withdraw`, {}),
    ];
    for (const response of writes) {
      expect([response.status, response.body.error.code]).toEqual([409, 'INVALID_STATE']);
      expect(response.body.error.message).toContain('Arşiv');
    }
    const view = await me.client.get(me.base);
    expect(view.status).toBe(200);
    expect(view.body.can).toEqual({ edit: false, submit: false, uploadTranscript: false, withdraw: false });
  });

  it('taslak etkinlik adaya "yok" gibi davranır', async () => {
    const event = await openEvent(t, { status: 'draft' });
    const me = await applicant(t);
    expect((await me.client.get(baseOf(event.id))).status).toBe(404);
    expect((await me.client.patch(baseOf(event.id), { fullName: 'Ece Örnek' })).status).toBe(404);
  });
});

describe('başvuru oturumu ve organizatör', () => {
  it('başvuru oturumu organizatör uçlarına giremez; oturumsuz istek 401 alır', async () => {
    const event = await openEvent(t);
    const me = await apply(event.id);
    const app = (await applicationOf(t, event.id, me.user.id))!;
    const paths = [
      ['get', `/api/events/${event.id}/applications`],
      ['get', `/api/events/${event.id}/applications/${app.id}`],
      ['post', `/api/events/${event.id}/applications/${app.id}/verify`],
      ['get', `/api/events/${event.id}/application-form`],
    ] as const;
    for (const [method, path] of paths) {
      expect((await me.client[method](path)).status, path).toBe(403);
      expect((await t.client()[method](path)).status, path).toBe(401);
    }
    // Organizatörün kendisi görür.
    const staff = await organizer(t, event.id);
    expect((await staff.client.get(`/api/events/${event.id}/applications`)).status).toBe(200);
  });
});

describe('geri çekme sonuca göre dallanmaz', () => {
  const results = ['selected', 'waitlisted', 'rejected'] as const;

  it('sonuçlar açıklanmadan asil, yedek ve ret aynı davranır: aynı cevap, aynı durum, aynı geçmiş', async () => {
    const event = await openEvent(t);
    const people = [];
    for (const status of results) {
      const who = await apply(event.id);
      await setResult(event.id, who, status);
      people.push({ who, status });
    }

    const responses = [];
    for (const { who } of people)
      responses.push(await who.client.post(`${who.base}/withdraw`, { reason: 'Vazgeçtim' }));
    // Hiçbir cevap gizli sonuca göre değişmez: reddi sızdıran "değişmedi" cevabı da yok.
    expect(responses.map((response) => [response.status, response.body])).toEqual(
      results.map(() => [200, { status: 'withdrawn' }]),
    );
    for (const { who, status } of people) {
      const app = (await applicationOf(t, event.id, who.user.id))!;
      expect(app.status, status).toBe('withdrawn');
      const history = await t.db
        .select()
        .from(applicationStatusHistory)
        .where(eq(applicationStatusHistory.applicationId, app.id));
      expect(history.at(-1), status).toMatchObject({
        fromStatus: status,
        toStatus: 'withdrawn',
        reason: 'Vazgeçtim',
      });
    }

    const again = [];
    for (const { who } of people) again.push(await who.client.post(`${who.base}/withdraw`, {}));
    expect(again.map((response) => [response.status, response.body.error.code])).toEqual(
      results.map(() => [409, 'INVALID_STATE']),
    );
    expect(new Set(again.map((response) => response.body.error.message)).size).toBe(1);
  });

  it('sonuçlar açıklanınca ret artık geri çekilemez ama asil ve yedek çekilebilir', async () => {
    const event = await openEvent(t);
    const selected = await apply(event.id);
    const waitlisted = await apply(event.id);
    const rejected = await apply(event.id);
    await setResult(event.id, selected, 'selected');
    await setResult(event.id, waitlisted, 'waitlisted');
    await setResult(event.id, rejected, 'rejected');
    await publishResults(event.id);

    expect((await rejected.client.get(rejected.base)).body.can.withdraw).toBe(false);
    const denied = await rejected.client.post(`${rejected.base}/withdraw`, {});
    expect([denied.status, denied.body.error.code]).toEqual([409, 'INVALID_STATE']);
    expect((await applicationOf(t, event.id, rejected.user.id))?.status).toBe('rejected');
    for (const who of [selected, waitlisted]) {
      expect((await who.client.post(`${who.base}/withdraw`, {})).body).toEqual({ status: 'withdrawn' });
    }
  });
});

describe('başvuru yazmaları etkinliğin e-posta alan adı kuralına bağlıdır', () => {
  it('başka etkinlik için açılmış oturumla alan adı kuralı dışındaki etkinliğe başvuru oluşturulamaz, dosya yüklenemez, gönderilemez', async () => {
    const restricted = await openEvent(t, { domains: ['baska-okul.test'] });
    const me = await applicant(t); // oturum etkinliğe bağlı değil: adres @ogr.ornek.test
    const base = baseOf(restricted.id);
    const attempts = [
      await me.client.patch(base, draftBody(campus)),
      await me.client.upload(`${base}/transcript`, { name: 'transkript.pdf', content: PDF }),
      await submitOf(me.client, base),
    ];
    for (const response of attempts) {
      expect([response.status, response.body.error.code]).toEqual([403, 'FORBIDDEN']);
      expect(response.body.error.message).toContain('@baska-okul.test');
    }
    // Hiçbir şey yazılmaz: ne başvuru satırı ne dosya kaydı kalır.
    expect(await applicationOf(t, restricted.id, me.user.id)).toBeUndefined();
    expect(await t.db.select().from(files).where(eq(files.eventId, restricted.id))).toHaveLength(0);

    const view = await me.client.get(base);
    expect(view.body.eligibility).toEqual({ blocked: true, domains: ['baska-okul.test'] });
    expect(view.body.can).toMatchObject({ edit: false, submit: false, uploadTranscript: false });
    // Aynı oturum kuralına uyan etkinliğe başvurabilir.
    const allowed = await openEvent(t);
    expect((await me.client.patch(baseOf(allowed.id), draftBody(campus))).status).toBe(200);
  });

  it('alan adı listesi boşsa her adresle başvurulur', async () => {
    const event = await openEvent(t, { domains: [] });
    const me = await applicant(t, `serbest-${event.id.slice(0, 8)}@baska-okul.test`);
    const done = await apply(event.id, me);
    expect((await applicationOf(t, event.id, done.user.id))?.status).toBe('submitted');
    const view = await me.client.get(baseOf(event.id));
    expect(view.body.eligibility).toEqual({ blocked: false, domains: [] });
  });

  it('alan adı sonradan çıkarılırsa taslak sahibi yazamaz ve gönderemez; gönderilmiş başvuru sahibi her şeyi yapabilir', async () => {
    const event = await openEvent(t);
    const draft = await applicant(t);
    const done = await apply(event.id);
    const base = baseOf(event.id);
    expect((await draft.client.patch(base, draftBody(campus))).status).toBe(200);
    await t.db
      .update(eventSettings)
      .set({ allowedEmailDomains: ['yeni-okul.test'] })
      .where(eq(eventSettings.eventId, event.id));

    for (const response of [
      await draft.client.patch(base, { fullName: 'Başka Ad' }),
      await draft.client.upload(`${base}/transcript`, { name: 'transkript.pdf', content: PDF }),
      await submitOf(draft.client, base),
    ]) {
      expect([response.status, response.body.error.code]).toEqual([403, 'FORBIDDEN']);
    }
    expect((await applicationOf(t, event.id, draft.user.id))?.fullName).toBe('Ece Örnek');
    expect((await draft.client.get(base)).body.eligibility.blocked).toBe(true);

    // Gönderilmiş başvuru: görür, günceller, geri çeker.
    const view = await done.client.get(base);
    expect(view.body.eligibility.blocked).toBe(false);
    expect(view.body.can.edit).toBe(true);
    expect((await done.client.patch(base, { motivation: 'Oyun yapmak istiyorum.' })).status).toBe(200);
    expect((await done.client.post(`${base}/withdraw`, {})).status).toBe(200);
  });
});

describe('form sürümü değişince', () => {
  const engine = (options: string[]) => ({
    key: 'oyun_motoru',
    label: 'Hangi oyun motoru?',
    type: 'select' as const,
    required: true,
    options,
  });
  const note = {
    key: 'not_alani',
    label: 'Eklemek istediğin bir şey var mı?',
    type: 'short_text' as const,
    required: false,
  };

  it('eski sürümle kayıt ve gönderim reddedilir; yazılanlar kaybolmaz, yanıtlar yalnızca aynı kalan sorular için taşınır', async () => {
    const event = await openEvent(t);
    const v1 = await addForm(event.id, 1, [
      engine(['Unity', 'Godot']),
      note,
      { key: 'silinecek', label: 'Silinecek soru', type: 'short_text', required: false },
    ]);
    const me = await applicant(t);
    const base = baseOf(event.id);
    const saved = await me.client.patch(
      base,
      draftBody(campus, {
        formVersionId: v1.id,
        extraAnswers: { oyun_motoru: 'Unity', not_alani: 'Merhaba', silinecek: 'x' },
      }),
    );
    expect(saved.status).toBe(200);
    expect(
      await me.client.upload(`${base}/transcript`, { name: 'transkript.pdf', content: PDF }),
    ).toMatchObject({
      status: 201,
    });

    // Organizatör yeni sürümü etkinleştirir: "oyun_motoru" anahtarı başka bir soruya (başka seçeneklere) kalır.
    const v2 = await addForm(event.id, 2, [
      engine(['Unreal', 'Godot']),
      note,
      { key: 'tecrube', label: 'Kaç yıldır kod yazıyorsun?', type: 'short_text', required: true },
    ]);

    // Adayın ekranında hâlâ v1 var: kayıt da gönderim de reddedilir, hiçbir şey yazılmaz.
    const stale = await me.client.patch(base, { formVersionId: v1.id, fullName: 'Yeni Ad' });
    expect([stale.status, stale.body.error.code]).toEqual([409, 'CONFLICT']);
    expect(stale.body.error.fields.formVersionId).toBeTruthy();
    // Sürüm söylemeden ek soru yanıtı yazmak da reddedilir: eski sayfa yeni sorunun anahtarına yazamaz.
    const unversioned = await me.client.patch(base, { extraAnswers: { tecrube: '3' } });
    expect([unversioned.status, unversioned.body.error.code]).toEqual([409, 'CONFLICT']);
    // "Form yok" gören eski sayfa da (açık null) yalnızca temel alanları kaydetse bile reddedilir.
    const noForm = await me.client.patch(base, { formVersionId: null, fullName: 'Yeni Ad' });
    expect([noForm.status, noForm.body.error.code]).toEqual([409, 'CONFLICT']);
    expect((await applicationOf(t, event.id, me.user.id))?.fullName).toBe('Ece Örnek');
    for (const formVersionId of [v1.id, null, v2.id]) {
      // v2.id: ekran yenilenmiş ama taslak hâlâ v1'de kayıtlı; önce yeni sürümde kaydedilmeli.
      const submit = await submitOf(me.client, base, { formVersionId });
      expect([submit.status, submit.body.error.code], String(formVersionId)).toEqual([409, 'CONFLICT']);
    }

    // Ekran yenilenir: yeni sürüm görünür, "gözden geçir" der; eski yanıtlardan yalnızca değişmeyen soru dolu gelir.
    const view = await me.client.get(base);
    expect(view.body.form).toMatchObject({ versionId: v2.id, reviewNeeded: true });
    expect(view.body.application.extraAnswers).toEqual({ not_alani: 'Merhaba' });

    // Yeni sürümle kaydedilince diğer girdiler kaybolmaz; eski yanıt yeni soruya yazılmaz.
    const resaved = await me.client.patch(base, {
      formVersionId: v2.id,
      fullName: 'Yeni Ad',
      extraAnswers: { tecrube: '3 yıl' },
    });
    expect(resaved.status).toBe(200);
    const app = (await applicationOf(t, event.id, me.user.id))!;
    expect(app).toMatchObject({ fullName: 'Yeni Ad', formVersionId: v2.id });
    expect(app.extraAnswers).toEqual({ not_alani: 'Merhaba', tecrube: '3 yıl' });
    expect((await me.client.get(base)).body.form.reviewNeeded).toBe(false);

    const unanswered = await submitOf(me.client, base);
    expect(unanswered.body.error.fields['extraAnswers.oyun_motoru']).toEqual(['Bu soruyu yanıtla']);
    await me.client.patch(base, { formVersionId: v2.id, extraAnswers: { oyun_motoru: 'Unreal' } });
    await scan(t, (await me.client.get(base)).body.transcript.id);
    const sent = await submitOf(me.client, base);
    expect([sent.status, sent.body.error]).toEqual([200, undefined]);
    expect((await applicationOf(t, event.id, me.user.id))?.formVersionId).toBe(v2.id);
  });

  it('gönderim ekranda görülen sürümü ister; sürümsüz istek reddedilir, etkin sürüm yoksa null gider', async () => {
    const event = await openEvent(t);
    const me = await applicant(t);
    const base = baseOf(event.id);
    await me.client.patch(base, draftBody(campus));
    const missing = await me.client.post(`${base}/submit`, {});
    expect([missing.status, missing.body.error.code]).toEqual([400, 'VALIDATION_FAILED']);
    // Etkin form yokken ekranın sürümü null'dır; başka bir sürüm kimliğiyle gönderilemez.
    expect((await me.client.get(base)).body.form.versionId).toBeNull();
    const wrong = await submitOf(me.client, base, { formVersionId: crypto.randomUUID() });
    expect([wrong.status, wrong.body.error.code]).toEqual([409, 'CONFLICT']);
  });

  it('gönderilmiş başvuruda ekrandaki sürüm, başvurunun bağlı olduğu sürümdür', async () => {
    const event = await openEvent(t);
    const v1 = await addForm(event.id, 1, [note]);
    const me = await apply(event.id, undefined, { formVersionId: v1.id });
    const v2 = await addForm(event.id, 2, [{ ...note, label: 'Başka bir soru' }]);
    // Başvuru v1'e bağlı kalır; v2'yi görmek zorunda değildir ama v2 kimliğiyle de yazamaz.
    expect((await me.client.get(me.base)).body.form.versionId).toBe(v1.id);
    const wrong = await me.client.patch(me.base, { formVersionId: v2.id, motivation: 'x' });
    expect([wrong.status, wrong.body.error.code]).toEqual([409, 'CONFLICT']);
    expect((await me.client.patch(me.base, { formVersionId: v1.id, motivation: 'Tamam' })).status).toBe(200);
  });
});
