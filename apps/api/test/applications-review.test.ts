import { and, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  applications,
  applicationStatusHistory,
  auditLogs,
  departments,
  documentRequests,
  emailDeliveries,
  files,
  formVersions,
} from '../src/db/schema/index.js';
import {
  createTestApp,
  MALWARE_MARKER,
  type TestApp,
  type TestClient,
  waitForBlockedQueries,
} from './support/app.js';
import {
  applicant,
  applicationBase,
  applicationOf,
  type Campus,
  createCampus,
  draftBody,
  ineligibleOf,
  openEvent,
  organizer,
  PDF,
  reviewedOf,
  scan,
  setWindow,
  submitApplication,
  submitOf,
  verifyOf,
} from './support/applicants.js';

let t: TestApp;
let campus: Campus;
beforeAll(async () => {
  t = await createTestApp();
  campus = await createCampus(t);
});
afterAll(() => t.close());

const apply = (eventId: string, overrides: Record<string, unknown> = {}) =>
  submitApplication(t, campus, eventId, overrides);

/** Başvuru satırı: durum, onay sütunları ve geçmiş doğrudan veritabanından okunur. */
const rowOf = async (applicationId: string) =>
  (await t.db.select().from(applications).where(eq(applications.id, applicationId)))[0]!;
const historyOf = async (applicationId: string) =>
  (
    await t.db
      .select()
      .from(applicationStatusHistory)
      .where(eq(applicationStatusHistory.applicationId, applicationId))
  ).map((row) => [row.fromStatus, row.toStatus, row.reason]);
const actionsOf = async (applicationId: string) =>
  (await t.db.select().from(auditLogs).where(eq(auditLogs.entityId, applicationId))).map((log) => log.action);

describe('kabul testi 07: başka etkinliğin yetkilisi ve yetkisiz roller', () => {
  it('başka etkinliğin organizatörü liste, detay, doğrulama ve uygun değil işlemlerini yapamaz', async () => {
    const [event, other] = [await openEvent(t), await openEvent(t)];
    const me = await apply(event.id);
    const intruder = await organizer(t, other.id);
    const base = `/api/events/${event.id}/applications`;

    for (const [method, path, body] of [
      ['GET', base, undefined],
      ['GET', `${base}/${me.applicationId}`, undefined],
      ['POST', `${base}/${me.applicationId}/verify`, {}],
      ['POST', `${base}/${me.applicationId}/ineligible`, { reason: 'Uygun değil gerekçesi' }],
      ['POST', `${base}/${me.applicationId}/document-request`, { reason: 'Okunmuyor', hours: 24 }],
      ['GET', `/api/events/${event.id}/application-form`, undefined],
    ] as const) {
      const response = await intruder.client.request(method, path, body);
      expect([response.status, response.body.error.code], `${method} ${path}`).toEqual([403, 'FORBIDDEN']);
    }
    expect((await rowOf(me.applicationId)).status).toBe('submitted');

    // Kendi etkinliğinin organizatörü başka etkinliğin başvurusunu adres değiştirerek de göremez.
    const own = await organizer(t, other.id);
    const crossed = await own.client.get(`/api/events/${other.id}/applications/${me.applicationId}`);
    expect([crossed.status, crossed.body.error.code]).toEqual([404, 'NOT_FOUND']);
    expect(
      (
        await own.client.post(`/api/events/${other.id}/applications/${me.applicationId}/verify`, {
          fileId: me.fileId,
          revision: 'x',
        })
      ).status,
    ).toBe(404);
  });

  it('jüri, eğitmen, yardımcı ve katılımcı başvuruları göremez', async () => {
    const event = await openEvent(t);
    const me = await apply(event.id);
    for (const role of ['jury', 'instructor', 'assistant', 'participant'] as const) {
      const user = await t.createUser();
      await t.grant(user.id, event.id, role);
      const client = await t.signIn(user);
      expect((await client.get(`/api/events/${event.id}/applications`)).status, role).toBe(403);
      expect(
        (await client.get(`/api/events/${event.id}/applications/${me.applicationId}`)).status,
        role,
      ).toBe(403);
      expect(
        (await client.post(`/api/events/${event.id}/applications/${me.applicationId}/verify`, {})).status,
        role,
      ).toBe(403);
    }
  });
});

describe('liste ve detay', () => {
  it('liste durum, kategori ve arama süzgeçlerini uygular; taslak yalnızca istenirse görünür; sayfalar', async () => {
    const event = await openEvent(t);
    const staff = await organizer(t, event.id);
    const ada = await apply(event.id, { fullName: 'Ada Yıldız', category: 'programmer' });
    const bora = await apply(event.id, { fullName: 'Bora 100% Kaya', category: 'designer' });
    await apply(event.id, { fullName: 'Ceren Demir', category: 'programmer' });
    const draft = await applicant(t);
    await draft.client.patch(applicationBase(event.id), draftBody(campus, { fullName: 'Deniz Taslak' }));
    await verifyOf(staff.client, event.id, ada.applicationId);

    const list = (query = '') => staff.client.get(`/api/events/${event.id}/applications${query}`);
    const names = (response: { body: { items: { fullName: string }[] } }) =>
      response.body.items.map((item) => item.fullName);

    const all = await list();
    expect(all.status).toBe(200);
    expect([all.body.total, names(all)]).toEqual([3, ['Ada Yıldız', 'Bora 100% Kaya', 'Ceren Demir']]); // başvuru sırasıyla
    expect(Object.keys(all.body.items[0]).sort()).toEqual(
      [
        'category',
        'classYear',
        'departmentName',
        'email',
        'facultyName',
        'fullName',
        'gpa',
        'id',
        'number',
        'status',
        'studentNo',
        'submittedAt',
        'transcriptStatus',
        'verified',
      ].sort(),
    );
    expect(all.body.items[0]).toMatchObject({
      status: 'verified',
      transcriptStatus: 'clean',
      verified: true,
    });
    expect(names(await list('?status=draft'))).toEqual(['Deniz Taslak']);
    expect(names(await list('?status=verified'))).toEqual(['Ada Yıldız']);
    expect(names(await list('?category=designer'))).toEqual(['Bora 100% Kaya']);
    expect(names(await list('?search=yıldız'))).toEqual(['Ada Yıldız']);
    expect(names(await list(`?search=${encodeURIComponent('100%')}`))).toEqual(['Bora 100% Kaya']);
    expect(names(await list(`?search=${encodeURIComponent('%%')}`))).toEqual([]); // joker karakter düz metindir
    const email = (await t.db.select().from(applications).where(eq(applications.id, bora.applicationId)))[0]!
      .email;
    expect(names(await list(`?search=${encodeURIComponent(email)}`))).toEqual(['Bora 100% Kaya']);

    const page = await list('?pageSize=2&page=2');
    expect([page.body.total, page.body.page, names(page)]).toEqual([3, 2, ['Ceren Demir']]);
    expect((await list('?status=beklemede')).status).toBe(400);
  });

  it('detay alanları, ek soru yanıtlarını, transkripti ve durum geçmişini verir', async () => {
    const event = await openEvent(t);
    const staff = await organizer(t, event.id);
    const formPath = `/api/events/${event.id}/application-form`;
    const form = await staff.client.post(formPath, {
      fields: [
        {
          key: 'oyun_motoru',
          label: 'Hangi oyun motoru?',
          type: 'select',
          required: true,
          options: ['Unity', 'Godot'],
        },
      ],
    });
    expect((await staff.client.post(`${formPath}/${form.body.id}/activate`, {})).status).toBe(204);

    const me = await applicant(t);
    const base = applicationBase(event.id);
    await me.client.patch(
      base,
      draftBody(campus, {
        technologies: 'Unity, C#',
        formVersionId: form.body.id,
        extraAnswers: { oyun_motoru: 'Godot' },
      }),
    );
    await me.client.upload(`${base}/transcript`, { name: 'transkript.pdf', content: PDF });
    expect((await submitOf(me.client, base)).status).toBe(200);
    const applicationId = (await applicationOf(t, event.id, me.user.id))!.id;

    const detail = await staff.client.get(`/api/events/${event.id}/applications/${applicationId}`);
    expect(detail.status).toBe(200);
    expect(detail.body.application).toMatchObject({
      status: 'submitted',
      fullName: 'Ece Örnek',
      email: me.user.email,
      technologies: ['Unity', 'C#'],
      facultyName: expect.stringContaining('Mühendislik'),
      departmentName: 'Bilgisayar Mühendisliği',
    });
    expect(detail.body.answers).toEqual([
      { key: 'oyun_motoru', label: 'Hangi oyun motoru?', type: 'select', value: 'Godot' },
    ]);
    expect(detail.body.transcript).toMatchObject({ name: 'transkript.pdf', status: 'quarantined' });
    expect(detail.body.history).toHaveLength(1);
    expect(detail.body.history[0]).toMatchObject({
      fromStatus: 'draft',
      toStatus: 'submitted',
      actorName: 'Test Kişisi',
    });
    // Transkript henüz taranmadı: doğrulama düğmesi kapalıdır.
    expect(detail.body.can).toEqual({ verify: false, ineligible: true, requestDocument: true });
  });
});

describe('doğrulama', () => {
  const verify = verifyOf;

  it('temiz transkriptli başvuru doğrulanır: dosyaya bağlanır, geçmişe ve denetime yazılır', async () => {
    const event = await openEvent(t);
    const staff = await organizer(t, event.id);
    const me = await apply(event.id);
    const response = await verify(staff.client, event.id, me.applicationId, { fileId: me.fileId });
    expect(response.status).toBe(204);
    const row = await rowOf(me.applicationId);
    expect(row).toMatchObject({
      status: 'verified',
      studentVerifiedBy: staff.user.id,
      verifiedFileId: me.fileId,
      transcriptFileId: me.fileId,
    });
    expect(row.studentVerifiedAt).not.toBeNull();
    expect(await historyOf(me.applicationId)).toEqual([
      ['draft', 'submitted', null],
      ['submitted', 'verified', null],
    ]);
    expect(await actionsOf(me.applicationId)).toContain('application.verified');
    const again = await verify(staff.client, event.id, me.applicationId);
    expect([again.status, again.body.error.code]).toEqual([409, 'INVALID_STATE']);
  });

  it('taranmamış, zararlı bulunmuş ve olmayan transkript doğrulanamaz; taslak da doğrulanamaz', async () => {
    const event = await openEvent(t);
    const staff = await organizer(t, event.id);

    // Taranmamış: gönderildi ama dosya hâlâ karantinada.
    const waiting = await applicant(t);
    const base = applicationBase(event.id);
    await waiting.client.patch(base, draftBody(campus));
    const upload = await waiting.client.upload(`${base}/transcript`, {
      name: 'transkript.pdf',
      content: PDF,
    });
    await submitOf(waiting.client, base);
    const waitingId = (await applicationOf(t, event.id, waiting.user.id))!.id;
    const early = await verify(staff.client, event.id, waitingId);
    expect([early.status, early.body.error.code]).toEqual([409, 'INVALID_STATE']);
    expect(early.body.error.message).toContain('güvenlik taramasından');
    await scan(t, upload.body.transcript.id);
    expect((await verify(staff.client, event.id, waitingId)).status).toBe(204);

    // Zararlı: tarama reddeder, aday zaten gönderemez; gönderilmiş başvuruda sonradan reddedilirse doğrulanamaz.
    const infected = await applicant(t);
    await infected.client.patch(base, draftBody(campus));
    const bad = await infected.client.upload(`${base}/transcript`, {
      name: 'transkript.pdf',
      content: Buffer.concat([PDF, Buffer.from(MALWARE_MARKER)]),
    });
    await submitOf(infected.client, base);
    const infectedId = (await applicationOf(t, event.id, infected.user.id))!.id;
    await scan(t, bad.body.transcript.id);
    expect((await t.db.select().from(files).where(eq(files.id, bad.body.transcript.id)))[0]?.status).toBe(
      'rejected',
    );
    expect((await verify(staff.client, event.id, infectedId)).status).toBe(409);
    const view = await infected.client.get(base);
    expect(view.body.transcript.status).toBe('rejected');

    // Taslak (gönderilmemiş) başvuru doğrulanamaz.
    const draft = await applicant(t);
    await draft.client.patch(base, draftBody(campus));
    const draftId = (await applicationOf(t, event.id, draft.user.id))!.id;
    expect((await verify(staff.client, event.id, draftId)).status).toBe(409);
  });

  it('doğrulama dosya sürümüne bağlıdır: aday dosyayı değiştirince onay düşer, eski dosyayı gören organizatör doğrulayamaz', async () => {
    const event = await openEvent(t);
    const staff = await organizer(t, event.id);
    const me = await apply(event.id);
    expect((await verify(staff.client, event.id, me.applicationId, { fileId: me.fileId })).status).toBe(204);

    const replaced = await me.client.upload(`${me.base}/transcript`, { name: 'yeni.pdf', content: PDF });
    expect(replaced.status).toBe(201);
    expect(replaced.body.status).toBe('submitted');
    const newFileId: string = replaced.body.transcript.id;
    expect(await rowOf(me.applicationId)).toMatchObject({
      status: 'submitted',
      transcriptFileId: newFileId,
      studentVerifiedAt: null,
      studentVerifiedBy: null,
      verifiedFileId: null,
    });
    expect((await historyOf(me.applicationId)).at(-1)).toEqual([
      'verified',
      'submitted',
      expect.stringContaining('Transkript değişti'),
    ]);

    // Organizatör ekranında hâlâ eski dosya açıktı: yeni dosyaya onay verilmiş olmaz.
    const stale = await verify(staff.client, event.id, me.applicationId, { fileId: me.fileId });
    expect([stale.status, stale.body.error.code]).toEqual([409, 'CONFLICT']);
    expect((await verify(staff.client, event.id, me.applicationId, { fileId: newFileId })).status).toBe(409); // henüz taranmadı
    await scan(t, newFileId);
    expect((await verify(staff.client, event.id, me.applicationId, { fileId: newFileId })).status).toBe(204);
    expect((await rowOf(me.applicationId)).verifiedFileId).toBe(newFileId);
  });

  it('doğrulanan bilgiler (öğrenci no, ad, not ortalaması) değişirse onay düşer; ilgisiz alan düşürmez', async () => {
    const event = await openEvent(t);
    const staff = await organizer(t, event.id);
    const me = await apply(event.id);
    await verify(staff.client, event.id, me.applicationId);

    expect((await me.client.patch(me.base, { motivation: 'Oyun yapmak istiyorum.' })).status).toBe(200);
    expect((await rowOf(me.applicationId)).status).toBe('verified');

    const changed = await me.client.patch(me.base, { studentNo: '2020-9999 1111' });
    expect([changed.status, changed.body.status]).toEqual([200, 'submitted']);
    expect(await rowOf(me.applicationId)).toMatchObject({
      status: 'submitted',
      studentNo: '202099991111',
      verifiedFileId: null,
      studentVerifiedAt: null,
    });
    expect(await actionsOf(me.applicationId)).toContain('application.verification_dropped');
  });
});

describe('uygun değil', () => {
  const ineligible = ineligibleOf;

  it('gerekçesiz ya da kısa gerekçeli istek reddedilir, durum değişmez', async () => {
    const event = await openEvent(t);
    const staff = await organizer(t, event.id);
    const me = await apply(event.id);
    for (const body of [{}, { reason: '' }, { reason: '   ' }, { reason: 'yok' }]) {
      const response = await ineligible(staff.client, event.id, me.applicationId, body);
      expect([response.status, response.body.error.code], JSON.stringify(body)).toEqual([
        400,
        'VALIDATION_FAILED',
      ]);
      expect(response.body.error.fields.reason).toBeTruthy();
    }
    expect((await rowOf(me.applicationId)).status).toBe('submitted');
  });

  it('gönderilmiş ya da doğrulanmış başvuru gerekçeyle kapanır; gerekçe geçmişe ve denetime yazılır, geri dönüş yoktur', async () => {
    const event = await openEvent(t);
    const staff = await organizer(t, event.id);
    const sent = await apply(event.id);
    const verified = await apply(event.id);
    await verifyOf(staff.client, event.id, verified.applicationId);

    for (const [who, from] of [
      [sent, 'submitted'],
      [verified, 'verified'],
    ] as const) {
      const response = await ineligible(staff.client, event.id, who.applicationId, {
        reason: 'Öğrenci belgesi geçersiz',
      });
      expect(response.status).toBe(204);
      expect((await rowOf(who.applicationId)).status).toBe('ineligible');
      expect((await historyOf(who.applicationId)).at(-1)).toEqual([
        from,
        'ineligible',
        'Öğrenci belgesi geçersiz',
      ]);
      const [log] = (
        await t.db.select().from(auditLogs).where(eq(auditLogs.entityId, who.applicationId))
      ).filter((entry) => entry.action === 'application.ineligible');
      expect(log?.reason).toBe('Öğrenci belgesi geçersiz');
    }
    const again = await ineligible(staff.client, event.id, sent.applicationId, {
      reason: 'İkinci kez deneme',
    });
    expect([again.status, again.body.error.code]).toEqual([409, 'INVALID_STATE']);
    // Kapanan başvuru aday tarafında da kilitlidir.
    expect((await sent.client.patch(sent.base, { motivation: 'x' })).status).toBe(409);
  });
});

describe('belgeyi yeniden yükle talebi', () => {
  it('süre bitse de talep açıkken aday yalnızca transkriptini yükleyebilir; yükleyince talep karşılanır', async () => {
    const event = await openEvent(t);
    const staff = await organizer(t, event.id);
    const me = await apply(event.id);
    await setWindow(t, event.id, 'closed');
    const blocked = await me.client.upload(`${me.base}/transcript`, { name: 'yeni.pdf', content: PDF });
    expect(blocked.body.error.code).toBe('DEADLINE_PASSED');

    const bad = await staff.client.post(
      `/api/events/${event.id}/applications/${me.applicationId}/document-request`,
      {
        reason: 'kısa',
        hours: 24,
      },
    );
    expect(bad.status).toBe(400);
    const request = await staff.client.post(
      `/api/events/${event.id}/applications/${me.applicationId}/document-request`,
      {
        reason: 'Transkriptin okunmuyor, daha net bir tarama yükle',
        hours: 48,
      },
    );
    expect(request.status).toBe(201);
    const duplicate = await staff.client.post(
      `/api/events/${event.id}/applications/${me.applicationId}/document-request`,
      {
        reason: 'Yine okunmuyor',
        hours: 24,
      },
    );
    expect([duplicate.status, duplicate.body.error.code]).toEqual([409, 'INVALID_STATE']);
    const mails = await t.db
      .select()
      .from(emailDeliveries)
      .where(
        and(
          eq(emailDeliveries.toEmail, me.user.email),
          eq(emailDeliveries.templateKey, 'document_requested'),
        ),
      );
    expect(mails).toHaveLength(1);

    const view = await me.client.get(me.base);
    expect(view.body.documentRequest.reason).toContain('okunmuyor');
    expect(view.body.can).toMatchObject({ edit: false, uploadTranscript: true });
    // Başka alan değiştirilemez, yalnızca transkript.
    expect((await me.client.patch(me.base, { motivation: 'x' })).body.error.code).toBe('DEADLINE_PASSED');
    const uploaded = await me.client.upload(`${me.base}/transcript`, { name: 'yeni.pdf', content: PDF });
    expect([uploaded.status, uploaded.body.status]).toEqual([201, 'submitted']);
    expect((await rowOf(me.applicationId)).transcriptFileId).toBe(uploaded.body.transcript.id);
    expect((await me.client.get(me.base)).body.documentRequest).toBeNull();
  });

  it('talep karşılanınca ve süresi dolunca yeniden yükleme kapanır', async () => {
    const event = await openEvent(t);
    const staff = await organizer(t, event.id);
    const me = await apply(event.id);
    const other = await apply(event.id);
    await setWindow(t, event.id, 'closed');
    for (const who of [me, other]) {
      const response = await staff.client.post(
        `/api/events/${event.id}/applications/${who.applicationId}/document-request`,
        { reason: 'Transkript yeniden gerekli', hours: 24 },
      );
      expect(response.status).toBe(201);
    }

    const first = await me.client.upload(`${me.base}/transcript`, { name: 'yeni.pdf', content: PDF });
    expect(first.status).toBe(201);
    expect(
      (
        await t.db.select().from(documentRequests).where(eq(documentRequests.applicationId, me.applicationId))
      )[0]?.fulfilledAt,
    ).not.toBeNull();
    const second = await me.client.upload(`${me.base}/transcript`, { name: 'bir-daha.pdf', content: PDF });
    expect(second.body.error.code).toBe('DEADLINE_PASSED');

    await t.db
      .update(documentRequests)
      .set({ expiresAt: sql`now() - interval '1 second'` })
      .where(eq(documentRequests.applicationId, other.applicationId));
    const expired = await other.client.upload(`${other.base}/transcript`, { name: 'gec.pdf', content: PDF });
    expect(expired.body.error.code).toBe('DEADLINE_PASSED');
    expect((await other.client.get(other.base)).body.documentRequest).toBeNull();
  });

  it('talep, başvurusu başka birine ait adayın süresini uzatmaz', async () => {
    const event = await openEvent(t);
    const staff = await organizer(t, event.id);
    const [asked, unasked] = [await apply(event.id), await apply(event.id)];
    await setWindow(t, event.id, 'closed');
    await staff.client.post(`/api/events/${event.id}/applications/${asked.applicationId}/document-request`, {
      reason: 'Transkript yeniden gerekli',
      hours: 24,
    });
    const response = await unasked.client.upload(`${unasked.base}/transcript`, {
      name: 'yeni.pdf',
      content: PDF,
    });
    expect(response.body.error.code).toBe('DEADLINE_PASSED');
  });
});

describe('form oluşturucu', () => {
  const field = {
    key: 'oyun_motoru',
    label: 'Hangi oyun motoru?',
    type: 'select',
    required: true,
    options: ['Unity', 'Godot'],
  };

  it('sürüm açılır, etkinleştirilir; etkin sürüm tektir ve eski sürüm korunur', async () => {
    const event = await openEvent(t);
    const staff = await organizer(t, event.id);
    const path = `/api/events/${event.id}/application-form`;
    expect((await staff.client.get(path)).body).toEqual([]);

    const first = await staff.client.post(path, { fields: [field] });
    expect([first.status, first.body.version]).toEqual([201, 1]);
    const second = await staff.client.post(path, {
      fields: [field, { key: 'not_alani', label: 'Notun var mı?', type: 'long_text' }],
    });
    expect(second.body.version).toBe(2);
    expect(
      (await staff.client.get(path)).body.map((version: { isActive: boolean }) => version.isActive),
    ).toEqual([false, false]);

    expect((await staff.client.post(`${path}/${first.body.id}/activate`, {})).status).toBe(204);
    expect((await staff.client.post(`${path}/${second.body.id}/activate`, {})).status).toBe(204);
    expect((await staff.client.post(`${path}/${second.body.id}/activate`, {})).status).toBe(204); // tekrar zararsız
    const versions = (await staff.client.get(path)).body;
    expect(
      versions.map((version: { version: number; isActive: boolean }) => [version.version, version.isActive]),
    ).toEqual([
      [2, true],
      [1, false],
    ]);
    expect(versions[0].fields.map((item: { key: string }) => item.key)).toEqual(['oyun_motoru', 'not_alani']);
    expect(versions[1].fields).toHaveLength(1);

    const actions = (await t.db.select().from(auditLogs).where(eq(auditLogs.eventId, event.id))).map(
      (log) => log.action,
    );
    expect(actions.filter((action) => action === 'application_form.version_activated')).toHaveLength(2);
  });

  it('başvuru doldurduğu sürüme bağlı kalır: eski sürümü geri açmak gönderilmiş başvuruyu etkilemez', async () => {
    const event = await openEvent(t);
    const staff = await organizer(t, event.id);
    const path = `/api/events/${event.id}/application-form`;
    const v1 = await staff.client.post(path, { fields: [field] });
    await staff.client.post(`${path}/${v1.body.id}/activate`, {});
    const me = await apply(event.id, { formVersionId: v1.body.id, extraAnswers: { oyun_motoru: 'Unity' } });
    expect((await applicationOf(t, event.id, me.user.id))?.formVersionId).toBe(v1.body.id);

    const v2 = await staff.client.post(path, {
      fields: [{ key: 'tecrube', label: 'Tecrüben?', type: 'short_text', required: true }],
    });
    await staff.client.post(`${path}/${v2.body.id}/activate`, {});
    const view = await me.client.get(me.base);
    expect(view.body.form.versionId).toBe(v1.body.id);
    expect((await staff.client.get(`${path}`)).body[1].applicationCount).toBe(1);
    const detail = await staff.client.get(`/api/events/${event.id}/applications/${me.applicationId}`);
    expect(detail.body.answers).toEqual([expect.objectContaining({ key: 'oyun_motoru', value: 'Unity' })]);
  });

  it('geçersiz tanımlar, başka etkinliğin sürümü ve yetkisiz roller reddedilir', async () => {
    const [event, other] = [await openEvent(t), await openEvent(t)];
    const staff = await organizer(t, event.id);
    const path = `/api/events/${event.id}/application-form`;
    for (const fields of [
      [{ ...field, options: ['Unity'] }],
      [{ ...field, key: 'Oyun Motoru' }],
      [field, field],
      [{ key: 'a', label: 'Kısa yanıt', type: 'short_text', options: ['x', 'y'] }],
      Array.from({ length: 21 }, (_, index) => ({
        key: `soru_${index}`,
        label: 'Bir soru',
        type: 'short_text',
      })),
    ]) {
      const response = await staff.client.post(path, { fields });
      expect([response.status, response.body.error.code]).toEqual([400, 'VALIDATION_FAILED']);
    }
    expect(await t.db.select().from(formVersions).where(eq(formVersions.eventId, event.id))).toHaveLength(0);

    const foreign = await organizer(t, other.id);
    const theirs = await foreign.client.post(`/api/events/${other.id}/application-form`, { fields: [field] });
    expect((await staff.client.post(`${path}/${theirs.body.id}/activate`, {})).status).toBe(404);
    expect((await foreign.client.post(path, { fields: [field] })).status).toBe(403);

    const jury = await t.createUser();
    await t.grant(jury.id, event.id, 'jury');
    expect((await (await t.signIn(jury)).post(path, { fields: [field] })).status).toBe(403);

    await t.db.execute(sql`update events set status = 'archived' where id = ${event.id}`);
    const archived = await staff.client.post(path, { fields: [field] });
    expect([archived.status, archived.body.error.code]).toEqual([409, 'INVALID_STATE']);
    expect((await staff.client.get(path)).status).toBe(200);
  });
});

describe('fakülte ve bölüm listesi', () => {
  it('oturum açmış kişi okur, oturumsuz okuyamaz; pasif bölüm listede görünmez', async () => {
    await t.db
      .insert(departments)
      .values({ facultyId: campus.facultyId, name: 'Kapalı Bölüm', isActive: false });
    const me = await applicant(t);
    const response = await me.client.get('/api/faculties');
    expect(response.status).toBe(200);
    const faculty = response.body.find((item: { id: string }) => item.id === campus.facultyId);
    expect(faculty.departments).toEqual([{ id: campus.departmentId, name: 'Bilgisayar Mühendisliği' }]);
    expect((await t.client().get('/api/faculties')).status).toBe(401);
  });
});

describe('karar, organizatörün incelediği sürüme bağlıdır', () => {
  const decisions = (eventId: string, applicationId: string) => ({
    verify: `/api/events/${eventId}/applications/${applicationId}/verify`,
    ineligible: `/api/events/${eventId}/applications/${applicationId}/ineligible`,
  });

  it('dosya kimliği ya da sürüm eksikse karar alınmaz, durum değişmez', async () => {
    const event = await openEvent(t);
    const staff = await organizer(t, event.id);
    const me = await apply(event.id);
    const seen = await reviewedOf(staff.client, event.id, me.applicationId);
    const urls = decisions(event.id, me.applicationId);
    for (const body of [{}, { fileId: seen.fileId }, { revision: seen.revision }]) {
      const verify = await staff.client.post(urls.verify, body);
      expect([verify.status, verify.body.error.code], JSON.stringify(body)).toEqual([
        400,
        'VALIDATION_FAILED',
      ]);
      const ineligible = await staff.client.post(urls.ineligible, { ...body, reason: 'Öğrenci değil' });
      expect([ineligible.status, ineligible.body.error.code]).toEqual([400, 'VALIDATION_FAILED']);
    }
    expect((await rowOf(me.applicationId)).status).toBe('submitted');
  });

  it('detay cevabı başvurunun sürümünü verir; aday bilgilerini değiştirince sürüm de değişir', async () => {
    const event = await openEvent(t);
    const staff = await organizer(t, event.id);
    const me = await apply(event.id);
    const before = await reviewedOf(staff.client, event.id, me.applicationId);
    expect(before.fileId).toBe(me.fileId);
    expect((await reviewedOf(staff.client, event.id, me.applicationId)).revision).toBe(before.revision);
    await me.client.patch(me.base, { motivation: 'Oyun yapmak istiyorum.' });
    expect((await reviewedOf(staff.client, event.id, me.applicationId)).revision).not.toBe(before.revision);
  });

  it('aday ad, numara ya da not ortalamasını değiştirince eski sürümü gören organizatör doğrulayamaz', async () => {
    const event = await openEvent(t);
    const staff = await organizer(t, event.id);
    const me = await apply(event.id);
    const seen = await reviewedOf(staff.client, event.id, me.applicationId); // organizatörün ekranı açık

    // Dosya aynı kalır; yalnızca bilgiler değişir. Eskiden bu doğrulama değişen bilgiyi de onaylardı.
    expect((await me.client.patch(me.base, { fullName: 'Başka Kişi', gpa: '1,00' })).status).toBe(200);
    const stale = await verifyOf(staff.client, event.id, me.applicationId, seen);
    expect([stale.status, stale.body.error.code]).toEqual([409, 'CONFLICT']);
    expect(stale.body.error.message).toContain('güncellemiş');
    expect(await rowOf(me.applicationId)).toMatchObject({ status: 'submitted', verifiedFileId: null });

    // Yeni hali açıp doğrulayan organizatör doğrulayabilir.
    const fresh = await reviewedOf(staff.client, event.id, me.applicationId);
    expect(fresh.fileId).toBe(seen.fileId);
    expect((await verifyOf(staff.client, event.id, me.applicationId, fresh)).status).toBe(204);
    expect(await rowOf(me.applicationId)).toMatchObject({ status: 'verified', fullName: 'Başka Kişi' });
  });

  it('uygun değil kararı da eski sürümle ve eski dosyayla reddedilir', async () => {
    const event = await openEvent(t);
    const staff = await organizer(t, event.id);
    const me = await apply(event.id);
    const seen = await reviewedOf(staff.client, event.id, me.applicationId);

    await me.client.patch(me.base, { studentNo: '2020-9999 1111' });
    const staleRevision = await ineligibleOf(staff.client, event.id, me.applicationId, {
      ...seen,
      reason: 'Öğrenci numarası geçersiz',
    });
    expect([staleRevision.status, staleRevision.body.error.code]).toEqual([409, 'CONFLICT']);

    const replaced = await me.client.upload(`${me.base}/transcript`, { name: 'yeni.pdf', content: PDF });
    expect(replaced.status).toBe(201);
    const fresh = await reviewedOf(staff.client, event.id, me.applicationId);
    const staleFile = await ineligibleOf(staff.client, event.id, me.applicationId, {
      ...fresh,
      fileId: me.fileId,
      reason: 'Öğrenci numarası geçersiz',
    });
    expect([staleFile.status, staleFile.body.error.code]).toEqual([409, 'CONFLICT']);
    expect(staleFile.body.error.message).toContain('transkripti değiştirmiş');
    expect((await rowOf(me.applicationId)).status).toBe('submitted');

    const done = await ineligibleOf(staff.client, event.id, me.applicationId, {
      ...fresh,
      reason: 'Öğrenci numarası geçersiz',
    });
    expect(done.status).toBe(204);
    expect((await rowOf(me.applicationId)).status).toBe('ineligible');
  });
});

type ApiResponse = Awaited<ReturnType<TestClient['request']>>;

describe('arşiv yarışı: organizatör yazmaları kilit altında etkinlik durumunu yeniden okur', () => {
  /**
   * Arşivleme gibi davranır: etkinlik satırını FOR UPDATE tutar, bırakınca durumu arşive çevirir. İstek erişim kapısından
   * yayındayken geçer, sonra bu kilitte bekler; kilit bırakılınca etkinlik artık arşivdedir.
   */
  async function archiveWhileWaiting(eventId: string, request: () => Promise<ApiResponse>) {
    let release!: () => void;
    let locked!: () => void;
    const released = new Promise<void>((resolve) => (release = resolve));
    const lockedSignal = new Promise<void>((resolve) => (locked = resolve));
    const holder = t.db.transaction(async (tx) => {
      await tx.execute(sql`select 1 from events where id = ${eventId} for update`);
      locked();
      await released;
      await tx.execute(sql`update events set status = 'archived' where id = ${eventId}`);
    });
    await lockedSignal;
    const pending = request();
    await waitForBlockedQueries(t.db, 1);
    release();
    await holder;
    return pending;
  }

  const expectArchived = (response: ApiResponse) => {
    expect([response.status, response.body.error.code]).toEqual([409, 'INVALID_STATE']);
    expect(response.body.error.message).toContain('Arşiv');
  };

  it('doğrulama ve uygun değil kararı arşivdeki etkinlikte yazılmaz', async () => {
    for (const decision of ['verify', 'ineligible'] as const) {
      const event = await openEvent(t);
      const staff = await organizer(t, event.id);
      const me = await apply(event.id);
      const response = await archiveWhileWaiting(event.id, () =>
        decision === 'verify'
          ? verifyOf(staff.client, event.id, me.applicationId)
          : ineligibleOf(staff.client, event.id, me.applicationId, { reason: 'Öğrenci değil' }),
      );
      expectArchived(response);
      expect((await rowOf(me.applicationId)).status, decision).toBe('submitted');
      expect(await historyOf(me.applicationId)).toEqual([['draft', 'submitted', null]]);
    }
  });

  it('belge talebi arşivdeki etkinlikte açılmaz', async () => {
    const event = await openEvent(t);
    const staff = await organizer(t, event.id);
    const me = await apply(event.id);
    const response = await archiveWhileWaiting(event.id, () =>
      staff.client.post(`/api/events/${event.id}/applications/${me.applicationId}/document-request`, {
        reason: 'Transkript yeniden gerekli',
        hours: 24,
      }),
    );
    expectArchived(response);
    expect(
      await t.db.select().from(documentRequests).where(eq(documentRequests.applicationId, me.applicationId)),
    ).toHaveLength(0);
  });

  it('form sürümü arşivdeki etkinlikte ne oluşturulur ne etkinleştirilir', async () => {
    const field = { key: 'oyun_motoru', label: 'Hangi oyun motoru?', type: 'short_text' };
    const created = await openEvent(t);
    const staffOfCreated = await organizer(t, created.id);
    const create = await archiveWhileWaiting(created.id, () =>
      staffOfCreated.client.post(`/api/events/${created.id}/application-form`, { fields: [field] }),
    );
    expectArchived(create);
    expect(await t.db.select().from(formVersions).where(eq(formVersions.eventId, created.id))).toHaveLength(
      0,
    );

    const event = await openEvent(t);
    const staff = await organizer(t, event.id);
    const version = await staff.client.post(`/api/events/${event.id}/application-form`, { fields: [field] });
    expect(version.status).toBe(201);
    const activate = await archiveWhileWaiting(event.id, () =>
      staff.client.post(`/api/events/${event.id}/application-form/${version.body.id}/activate`, {}),
    );
    expectArchived(activate);
    const [row] = await t.db.select().from(formVersions).where(eq(formVersions.id, version.body.id));
    expect(row?.isActive).toBe(false);
  });
});

describe('belge talebi, yeni dosya taramadan geçemezse', () => {
  it('talep süresi bitene kadar yeniden açık sayılır; kullanılabilir dosya yüklenince kapanır', async () => {
    const event = await openEvent(t);
    const staff = await organizer(t, event.id);
    const me = await apply(event.id);
    await setWindow(t, event.id, 'closed');
    const asked = await staff.client.post(
      `/api/events/${event.id}/applications/${me.applicationId}/document-request`,
      { reason: 'Transkript yeniden gerekli', hours: 48 },
    );
    expect(asked.status).toBe(201);

    const bad = await me.client.upload(`${me.base}/transcript`, {
      name: 'yeni.pdf',
      content: Buffer.concat([PDF, Buffer.from(MALWARE_MARKER)]),
    });
    expect(bad.status).toBe(201);
    // Dosya taranırken talep karşılanmış görünür: art arda yükleme yapılamaz.
    const scanning = await me.client.get(me.base);
    expect([scanning.body.documentRequest, scanning.body.can.uploadTranscript]).toEqual([null, false]);

    await scan(t, bad.body.transcript.id); // tarayıcı reddeder
    const view = await me.client.get(me.base);
    expect(view.body.transcript.status).toBe('rejected');
    expect(view.body.documentRequest.reason).toContain('yeniden gerekli');
    expect(view.body.can.uploadTranscript).toBe(true);

    const good = await me.client.upload(`${me.base}/transcript`, { name: 'temiz.pdf', content: PDF });
    expect([good.status, good.body.status]).toEqual([201, 'submitted']);
    await scan(t, good.body.transcript.id);
    const done = await me.client.get(me.base);
    expect([done.body.transcript.status, done.body.documentRequest]).toEqual(['clean', null]);
    const third = await me.client.upload(`${me.base}/transcript`, { name: 'fazla.pdf', content: PDF });
    expect(third.body.error.code).toBe('DEADLINE_PASSED');
  });

  it('süresi dolan talep reddedilen dosyadan sonra da yeniden açılmaz', async () => {
    const event = await openEvent(t);
    const staff = await organizer(t, event.id);
    const me = await apply(event.id);
    await setWindow(t, event.id, 'closed');
    await staff.client.post(`/api/events/${event.id}/applications/${me.applicationId}/document-request`, {
      reason: 'Transkript yeniden gerekli',
      hours: 24,
    });
    const bad = await me.client.upload(`${me.base}/transcript`, {
      name: 'yeni.pdf',
      content: Buffer.concat([PDF, Buffer.from(MALWARE_MARKER)]),
    });
    await scan(t, bad.body.transcript.id);
    await t.db
      .update(documentRequests)
      .set({ expiresAt: sql`now() - interval '1 second'` })
      .where(eq(documentRequests.applicationId, me.applicationId));
    const view = await me.client.get(me.base);
    expect([view.body.documentRequest, view.body.can.uploadTranscript]).toEqual([null, false]);
    expect((await me.client.upload(`${me.base}/transcript`, { name: 'gec.pdf', content: PDF })).status).toBe(
      409,
    );
  });
});
