import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  attendanceRecords,
  attendanceSessions,
  auditLogs,
  earnings,
  emailDeliveries,
  trainingFeedback,
  trainings,
} from '../src/db/schema/index.js';
import { FilesProcessor } from '../src/modules/files/files.processor.js';
import { createTestApp, type TestApp } from './support/app.js';
import { HOUR, TrainingWorld } from './support/training.js';

let t: TestApp;
let world: TrainingWorld;
beforeAll(async () => {
  t = await createTestApp();
  world = new TrainingWorld(t);
});
afterAll(() => t.close());

const PDF = Buffer.from('%PDF-1.4\n1 0 obj << >> endobj\ntrailer << >>\n%%EOF\n');
const iso = (offsetMs: number) => new Date(Date.now() + offsetMs).toISOString();

/** Etkinlik, organizatör, iki eğitmen, bir yardımcı ve iki katılımcı; bir eğitim (ikinci eğitmen o eğitimin ekibinde değil). */
async function seed() {
  const event = await world.event();
  const organizer = await world.member(event.id, 'organizer', 'Organizatör Ayşe');
  const instructor = await world.member(event.id, 'instructor', 'Eğitmen Ali');
  const other = await world.member(event.id, 'instructor', 'Eğitmen Veli');
  const assistant = await world.member(event.id, 'assistant', 'Yardımcı Can');
  const ece = await world.participant(event.id, { name: 'Katılımcı Ece' });
  const deniz = await world.participant(event.id, { name: 'Katılımcı Deniz' });
  const created = await organizer.client.post(`/api/events/${event.id}/trainings`, {
    title: 'Unity temelleri',
    description: 'Sahne, nesne, bileşen.',
    location: 'B Blok Lab 1',
    startsAt: iso(2 * HOUR),
    endsAt: iso(4 * HOUR),
  });
  expect(created.status).toBe(201);
  const trainingId = created.body.id as string;
  const base = `/api/events/${event.id}/trainings/${trainingId}`;
  const staff = await organizer.client.post(`${base}/staff`, { userId: instructor.id, role: 'instructor' });
  expect(staff.status).toBe(201);
  return { event, organizer, instructor, other, assistant, ece, deniz, trainingId, base };
}
type Seed = Awaited<ReturnType<typeof seed>>;

describe('eğitim ekleme ve düzenleme', () => {
  it('organizatör ekler, takvimde günlük sırayla görünür; geçersiz saat aralığı reddedilir', async () => {
    const s = await seed();
    const list = await s.organizer.client.get(`/api/events/${s.event.id}/trainings`);
    expect(list.status).toBe(200);
    expect(list.body).toHaveLength(1);
    expect(list.body[0]).toMatchObject({
      title: 'Unity temelleri',
      status: 'planned',
      canManage: true,
      staff: [{ name: 'Eğitmen Ali', role: 'instructor' }],
    });

    const bad = await s.organizer.client.post(`/api/events/${s.event.id}/trainings`, {
      title: 'Ters saat',
      startsAt: iso(4 * HOUR),
      endsAt: iso(2 * HOUR),
    });
    expect([bad.status, bad.body.error.code]).toEqual([400, 'VALIDATION_FAILED']);
    expect(Object.keys(bad.body.error.fields)).toContain('endsAt');
  });

  it('eğitmen, yardımcı ve katılımcı eğitim ekleyemez ya da değiştiremez; takvimi görürler', async () => {
    const s = await seed();
    const body = { title: 'Yetkisiz', startsAt: iso(HOUR), endsAt: iso(2 * HOUR) };
    for (const who of [s.instructor, s.assistant, s.ece]) {
      expect((await who.client.post(`/api/events/${s.event.id}/trainings`, body)).status).toBe(403);
      expect((await who.client.patch(s.base, body)).status).toBe(403);
      expect((await who.client.post(`${s.base}/cancel`, { reason: 'Deneme iptali' })).status).toBe(403);
      expect((await who.client.get(`/api/events/${s.event.id}/trainings`)).status).toBe(200);
    }
    const mine = await s.instructor.client.get(s.base);
    expect(mine.body).toMatchObject({ canManage: true });
    const notMine = await s.other.client.get(s.base);
    expect(notMine.body).toMatchObject({ canManage: false });
  });

  it('başka etkinliğin organizatörü ve jüri eğitim uçlarına giremez', async () => {
    const s = await seed();
    const foreign = await world.event();
    const outsider = await world.member(foreign.id, 'organizer');
    const jury = await world.member(s.event.id, 'jury');
    for (const who of [outsider, jury]) {
      expect((await who.client.get(`/api/events/${s.event.id}/trainings`)).status).toBe(403);
      expect((await who.client.get(s.base)).status).toBe(403);
      expect((await who.client.get(`${s.base}/materials`)).status).toBe(403);
      expect((await who.client.get(`${s.base}/questions`)).status).toBe(403);
      expect((await who.client.get(`${s.base}/feedback`)).status).toBe(403);
      expect((await who.client.post(`${s.base}/cancel`, { reason: 'Yetkisiz deneme' })).status).toBe(403);
    }
    // Başka etkinliğin kimliğiyle kendi etkinliğinin eğitimine erişim: eğitim o etkinlikte yok.
    const cross = await outsider.client.get(`/api/events/${foreign.id}/trainings/${s.trainingId}`);
    expect(cross.status).toBe(404);
  });

  it('ekip ataması rol ister, hakediş satırı açar, mükerrer atamayı reddeder', async () => {
    const s = await seed();
    const [row] = await t.db.select().from(earnings).where(eq(earnings.userId, s.instructor.id));
    expect(row).toMatchObject({ plannedMinutes: 120, status: 'pending', actualMinutes: null });

    // Eğitmen rolü olan kişi yardımcı olarak atanamaz; rolü olmayan hiç atanamaz.
    const wrongRole = await s.organizer.client.post(`${s.base}/staff`, {
      userId: s.other.id,
      role: 'assistant',
    });
    expect([wrongRole.status, wrongRole.body.error.code]).toEqual([409, 'INVALID_STATE']);
    const noRole = await s.organizer.client.post(`${s.base}/staff`, { userId: s.ece.id, role: 'instructor' });
    expect(noRole.status).toBe(409);
    const twice = await s.organizer.client.post(`${s.base}/staff`, {
      userId: s.instructor.id,
      role: 'instructor',
    });
    expect([twice.status, twice.body.error.code]).toEqual([409, 'CONFLICT']);

    const second = await s.organizer.client.post(`${s.base}/staff`, {
      userId: s.assistant.id,
      role: 'assistant',
    });
    expect(second.status).toBe(201);
    const detail = await s.organizer.client.get(s.base);
    expect(detail.body.staff.map((member: { name: string }) => member.name).sort()).toEqual([
      'Eğitmen Ali',
      'Yardımcı Can',
    ]);

    // Henüz işlenmemiş hakediş varsa çıkarılabilir, hakediş satırı da gider.
    const removed = await s.organizer.client.delete(`${s.base}/staff/${second.body.id}`);
    expect(removed.status).toBe(204);
    expect(await t.db.select().from(earnings).where(eq(earnings.userId, s.assistant.id))).toHaveLength(0);
  });

  it('süre girilmiş hakedişi olan kişi ekipten çıkarılamaz', async () => {
    const s = await seed();
    const [row] = await t.db.select().from(earnings).where(eq(earnings.userId, s.instructor.id));
    await s.organizer.client.post(`/api/events/${s.event.id}/earnings/${row!.id}/actual`, {
      actualMinutes: 100,
    });
    const staffId = (await s.organizer.client.get(s.base)).body.staff[0].id;
    const response = await s.organizer.client.delete(`${s.base}/staff/${staffId}`);
    expect([response.status, response.body.error.code]).toEqual([409, 'INVALID_STATE']);
  });
});

describe('program değişikliği e-postası', () => {
  const mails = (eventId: string) =>
    t.db
      .select()
      .from(emailDeliveries)
      .where(and(eq(emailDeliveries.eventId, eventId), eq(emailDeliveries.templateKey, 'training_changed')));

  it('saat değişince katılımcılara ve ekibe tek e-posta gider; yalnızca başlık değişirse gitmez', async () => {
    const s = await seed();
    const [row] = await t.db.select().from(trainings).where(eq(trainings.id, s.trainingId));
    // Yalnızca başlık değişir: saat ve konum aynı kalır, e-posta gitmez.
    const keep = {
      title: 'Yalnızca başlık',
      description: row!.description,
      location: row!.location,
      startsAt: row!.startsAt.toISOString(),
      endsAt: row!.endsAt.toISOString(),
    };
    expect((await s.organizer.client.patch(s.base, keep)).status).toBe(200);
    const before = (await mails(s.event.id)).length;
    expect(before).toBe(0);

    const later = { startsAt: iso(5 * HOUR), endsAt: iso(8 * HOUR) };
    const moved = await s.organizer.client.patch(s.base, { ...keep, ...later });
    expect(moved.status).toBe(200);
    const sent = (await mails(s.event.id)).slice(before);
    // Ekip: Ali. Katılımcılar: Ece, Deniz. Üç kişi, üç e-posta.
    const recipients = sent.map((mail) => mail.toEmail).sort();
    expect(recipients).toEqual([s.instructor.email, s.ece.email, s.deniz.email].sort());
    expect(sent[0]!.data).toMatchObject({ title: 'Yalnızca başlık', location: 'B Blok Lab 1' });
    expect(String(sent[0]!.data.change)).toContain('Zaman değişti');

    const locationOnly = await s.organizer.client.patch(s.base, { ...keep, ...later, location: 'C Blok' });
    expect(locationOnly.status).toBe(200);
    const placeMails = (await mails(s.event.id)).filter(
      (mail) => mail.data.change === 'Yer değişti. Eski: B Blok Lab 1.',
    );
    expect(placeMails).toHaveLength(3);
  });

  it('hem ekipte hem katılımcı olan kişi tek e-posta alır; iptalde de gider; plan süresi güncellenir', async () => {
    const s = await seed();
    // Ece katılımcı ve aynı zamanda ekipte olsun.
    await t.grant(s.ece.id, s.event.id, 'assistant');
    const joined = await s.organizer.client.post(`${s.base}/staff`, { userId: s.ece.id, role: 'assistant' });
    expect(joined.status).toBe(201);
    const [row] = await t.db.select().from(trainings).where(eq(trainings.id, s.trainingId));
    const longer = await s.organizer.client.patch(s.base, {
      title: row!.title,
      description: row!.description,
      location: row!.location,
      startsAt: row!.startsAt.toISOString(),
      endsAt: new Date(row!.endsAt.getTime() + HOUR).toISOString(),
    });
    expect(longer.status).toBe(200);
    const sent = await mails(s.event.id);
    expect(sent.filter((mail) => mail.toEmail === s.ece.email)).toHaveLength(1);
    // Süre 2 saatten 3 saate çıktı: bekleyen hakedişlerin planlanan süresi de yenilendi.
    const planned = await t.db
      .select({ minutes: earnings.plannedMinutes })
      .from(earnings)
      .where(eq(earnings.eventId, s.event.id));
    expect(planned.map((row) => row.minutes)).toEqual([180, 180]);

    const cancelled = await s.organizer.client.post(`${s.base}/cancel`, { reason: 'Eğitmen hastalandı' });
    expect([cancelled.status, cancelled.body.status]).toEqual([200, 'cancelled']);
    const afterCancel = (await mails(s.event.id)).filter((mail) =>
      String(mail.data.change).includes('iptal'),
    );
    expect(afterCancel.map((mail) => mail.toEmail).sort()).toEqual(
      [s.instructor.email, s.ece.email, s.deniz.email].sort(),
    );
    expect(String(afterCancel[0]!.data.change)).toContain('Eğitmen hastalandı');
    const audit = await t.db.select().from(auditLogs).where(eq(auditLogs.entityId, s.trainingId));
    expect(audit.map((entry) => entry.action)).toEqual(
      expect.arrayContaining(['training.created', 'training.updated', 'training.cancelled']),
    );
    // İptal edilen eğitim değiştirilemez, ikinci kez iptal edilemez.
    expect((await s.organizer.client.post(`${s.base}/cancel`, { reason: 'İkinci iptal' })).status).toBe(409);
  });
});

describe('materyal', () => {
  it('ekip ve organizatör metin ile bağlantı ekler; katılımcı ve başka eğitimin ekibi ekleyemez; herkes görür', async () => {
    const s = await seed();
    const note = await s.instructor.client.post(`${s.base}/materials`, {
      kind: 'note',
      title: 'Ders notu',
      body: 'Önce sahneyi aç.',
    });
    expect(note.status).toBe(201);
    const link = await s.organizer.client.post(`${s.base}/materials`, {
      kind: 'video',
      title: 'Kayıt',
      url: 'https://ornek.test/video',
    });
    expect(link.status).toBe(201);

    for (const [who, expected] of [
      [s.ece, 403],
      [s.other, 403], // başka eğitimin eğitmeni
    ] as const) {
      const response = await who.client.post(`${s.base}/materials`, {
        kind: 'note',
        title: 'Yetkisiz',
        body: 'x',
      });
      expect(response.status).toBe(expected);
    }
    for (const bad of [
      { kind: 'link', title: 'Tehlikeli', url: 'javascript:alert(1)' },
      { kind: 'link', title: 'Şifresiz', url: 'http://ornek.test' },
      { kind: 'note', title: 'İkisi birden', body: 'x', url: 'https://ornek.test' },
      { kind: 'note', title: 'Boş' },
    ]) {
      const response = await s.instructor.client.post(`${s.base}/materials`, bad);
      expect([response.status, response.body.error.code], bad.title).toEqual([400, 'VALIDATION_FAILED']);
    }

    for (const who of [s.ece, s.assistant, s.other]) {
      const list = await who.client.get(`${s.base}/materials`);
      expect(list.status).toBe(200);
      expect(list.body.map((item: { title: string }) => item.title).sort()).toEqual(['Ders notu', 'Kayıt']);
    }
  });

  it('dosya yüklenir, taranmadan indirilemez; taranınca etkinlik üyeleri indirir, dışarıdakiler ve jüri indiremez', async () => {
    const s = await seed();
    const uploaded = await s.instructor.client.upload(
      `${s.base}/materials/upload?kind=slides&title=${encodeURIComponent('Sunum (PDF)')}`,
      { name: 'sunum.pdf', content: PDF },
    );
    expect(uploaded.status).toBe(201);
    const materialId = uploaded.body.id as string;
    const url = `${s.base}/materials/${materialId}/file`;

    const listed = await s.ece.client.get(`${s.base}/materials`);
    expect(listed.body[0]).toMatchObject({
      title: 'Sunum (PDF)',
      kind: 'slides',
      file: { name: 'sunum.pdf', ready: false },
    });
    const early = await s.ece.client.get(url);
    expect([early.status, early.body.error.code]).toEqual([409, 'INVALID_STATE']);

    await t.app.get(FilesProcessor).process({ fileId: uploaded.body.fileId }, { isLast: false });
    expect((await s.ece.client.get(`${s.base}/materials`)).body[0].file.ready).toBe(true);
    for (const who of [s.ece, s.instructor, s.other, s.assistant, s.organizer]) {
      const download = await who.client.get(url);
      expect(download.status).toBe(200);
      expect(download.bytes.equals(PDF)).toBe(true);
      expect(download.headers.get('content-disposition')).toMatch(/^attachment;/);
      expect(download.headers.get('x-content-type-options')).toBe('nosniff');
      expect(download.headers.get('cache-control')).toContain('no-store');
    }
    const foreignEvent = await world.event();
    const foreign = { ...(await world.member(foreignEvent.id, 'organizer')), eventId: foreignEvent.id };
    const jury = await world.member(s.event.id, 'jury');
    expect((await foreign.client.get(url)).status).toBe(403);
    expect((await jury.client.get(url)).status).toBe(403);
    // Başka etkinliğin yolundan (kendi organizatörü olduğu etkinlikten) bu etkinliğin materyali bulunamaz.
    const wrongEvent = await foreign.client.get(
      `/api/events/${foreign.eventId}/trainings/${s.trainingId}/materials/${materialId}/file`,
    );
    expect(wrongEvent.status).toBe(404);
  });

  it('izin verilmeyen dosya türü ve katılımcının yüklemesi reddedilir', async () => {
    const s = await seed();
    const exe = Buffer.concat([Buffer.from('MZ'), Buffer.alloc(100, 0x90)]);
    const bad = await s.instructor.client.upload(`${s.base}/materials/upload?kind=pdf&title=Zararli`, {
      name: 'sunum.pdf',
      content: exe,
    });
    expect([bad.status, bad.body.error.code]).toEqual([422, 'FILE_REJECTED']);
    const byParticipant = await s.ece.client.upload(`${s.base}/materials/upload?kind=pdf&title=Katilimci`, {
      name: 'sunum.pdf',
      content: PDF,
    });
    expect(byParticipant.status).toBe(403);
    const noTitle = await s.instructor.client.upload(`${s.base}/materials/upload?kind=pdf`, {
      name: 'sunum.pdf',
      content: PDF,
    });
    expect(noTitle.status).toBe(400);
  });
});

describe('soru–cevap', () => {
  it('katılımcı sorar, eğitimin ekibi cevaplar; soranın adı yalnızca ekibe ve sahibine görünür', async () => {
    const s = await seed();
    const asked = await s.ece.client.post(`${s.base}/questions`, { body: 'Prefab nedir?' });
    expect(asked.status).toBe(201);
    expect((await s.ece.client.post(`${s.base}/questions`, { body: 'abc' })).status).toBe(400);
    expect((await s.instructor.client.post(`${s.base}/questions`, { body: 'Eğitmen soramaz.' })).status).toBe(
      403,
    );

    const noAnswer = await s.ece.client.post(`${s.base}/questions/${asked.body.id}/answer`, {
      answer: 'Kendi cevabım',
    });
    expect(noAnswer.status).toBe(403);
    const otherTeam = await s.other.client.post(`${s.base}/questions/${asked.body.id}/answer`, {
      answer: 'Başka eğitimin eğitmeni',
    });
    expect(otherTeam.status).toBe(403);
    const answered = await s.instructor.client.post(`${s.base}/questions/${asked.body.id}/answer`, {
      answer: 'Yeniden kullanılabilir nesne şablonu.',
    });
    expect(answered.status).toBe(200);

    const asTeam = (await s.instructor.client.get(`${s.base}/questions`)).body[0];
    expect(asTeam).toMatchObject({
      authorName: 'Katılımcı Ece',
      answer: 'Yeniden kullanılabilir nesne şablonu.',
    });
    const asOwner = (await s.ece.client.get(`${s.base}/questions`)).body[0];
    expect(asOwner).toMatchObject({ authorName: 'Katılımcı Ece', mine: true });
    const asOther = (await s.deniz.client.get(`${s.base}/questions`)).body[0];
    expect(asOther).toMatchObject({ authorName: 'Bir katılımcı', mine: false });
  });
});

describe('değerlendirme', () => {
  async function attend(s: Seed, participantId: string, status: 'present' | 'late' | 'absent') {
    const [session] = await t.db
      .insert(attendanceSessions)
      .values({
        eventId: s.event.id,
        trainingId: s.trainingId,
        title: 'Oturum',
        startsAt: new Date(Date.now() - 3 * HOUR),
        endsAt: new Date(Date.now() - 2 * HOUR),
      })
      .onConflictDoNothing()
      .returning();
    const sessionId =
      session?.id ??
      (
        await t.db.select().from(attendanceSessions).where(eq(attendanceSessions.trainingId, s.trainingId))
      )[0]!.id;
    await t.db.insert(attendanceRecords).values({
      eventId: s.event.id,
      sessionId,
      participantId,
      status,
      method: 'manual',
      recordedBy: s.organizer.id,
    });
  }

  it('eğitim bitmeden, katılmadan ya da ikinci kez değerlendirilemez; katılan bir kez verir', async () => {
    const s = await seed();
    const early = await s.ece.client.post(`${s.base}/feedback`, { rating: 5, comment: 'Harika' });
    expect([early.status, early.body.error.code]).toEqual([409, 'INVALID_STATE']);
    expect((await s.ece.client.get(`${s.base}/feedback`)).body).toMatchObject({ canSubmit: false });

    // Eğitim bitti, ama Deniz yoklamada yok; Ece "geldi".
    await t.db
      .update(trainings)
      .set({ startsAt: new Date(Date.now() - 3 * HOUR), endsAt: new Date(Date.now() - HOUR) })
      .where(eq(trainings.id, s.trainingId));
    await attend(s, s.ece.participantId, 'present');
    await attend(s, s.deniz.participantId, 'absent');
    const absent = await s.deniz.client.post(`${s.base}/feedback`, { rating: 1, comment: 'Katılmadım' });
    expect([absent.status, absent.body.error.code]).toEqual([409, 'INVALID_STATE']);

    for (const bad of [{ rating: 0 }, { rating: 6 }, { rating: 3.5 }, {}]) {
      expect((await s.ece.client.post(`${s.base}/feedback`, bad)).status, JSON.stringify(bad)).toBe(400);
    }
    expect((await s.ece.client.get(`${s.base}/feedback`)).body).toMatchObject({ canSubmit: true });
    const given = await s.ece.client.post(`${s.base}/feedback`, { rating: 4, comment: 'İyiydi' });
    expect(given.status).toBe(201);
    const again = await s.ece.client.post(`${s.base}/feedback`, { rating: 5 });
    expect([again.status, again.body.error.code]).toEqual([409, 'CONFLICT']);
    expect(
      await t.db.select().from(trainingFeedback).where(eq(trainingFeedback.trainingId, s.trainingId)),
    ).toHaveLength(1);

    const summary = (await s.instructor.client.get(`${s.base}/feedback`)).body;
    expect(summary).toMatchObject({
      kind: 'team',
      count: 1,
      average: 4,
      items: [{ rating: 4, comment: 'İyiydi' }],
    });
    expect(JSON.stringify(summary)).not.toContain('Ece'); // adsız
    expect((await s.other.client.get(`${s.base}/feedback`)).status).toBe(403);
  });

  it('iptal edilen eğitim değerlendirilemez', async () => {
    const s = await seed();
    await attend(s, s.ece.participantId, 'present');
    await t.db.update(trainings).set({ status: 'cancelled' }).where(eq(trainings.id, s.trainingId));
    const response = await s.ece.client.post(`${s.base}/feedback`, { rating: 5 });
    expect([response.status, response.body.error.code]).toEqual([409, 'INVALID_STATE']);
  });
});
