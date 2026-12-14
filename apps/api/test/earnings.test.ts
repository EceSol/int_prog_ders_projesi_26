import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditLogs, earningAdjustments, earnings, rateCards, trainingStaff } from '../src/db/schema/index.js';
import { createTestApp, type TestApp } from './support/app.js';
import { HOUR, TrainingWorld } from './support/training.js';

let t: TestApp;
let world: TrainingWorld;
beforeAll(async () => {
  t = await createTestApp();
  world = new TrainingWorld(t);
});
afterAll(() => t.close());

const iso = (offsetMs: number) => new Date(Date.now() + offsetMs).toISOString();

/** Organizatör, iki eğitmen ve bir yardımcı; iki saatlik bir eğitimin ekibi. */
async function seed() {
  const event = await world.event();
  const organizer = await world.member(event.id, 'organizer', 'Organizatör Ayşe');
  const ali = await world.member(event.id, 'instructor', 'Eğitmen Ali');
  const veli = await world.member(event.id, 'instructor', 'Eğitmen Veli');
  const can = await world.member(event.id, 'assistant', 'Yardımcı Can');
  const base = `/api/events/${event.id}`;
  const training = async (title = 'Unity temelleri', hours = 2) =>
    (
      await organizer.client.post(`${base}/trainings`, {
        title,
        startsAt: iso(-3 * HOUR),
        endsAt: iso((hours - 3) * HOUR),
      })
    ).body.id as string;
  const trainingId = await training();
  const assign = async (id: string, userId: string, role: 'instructor' | 'assistant') => {
    const response = await organizer.client.post(`${base}/trainings/${id}/staff`, { userId, role });
    expect(response.status).toBe(201);
  };
  await assign(trainingId, ali.id, 'instructor');
  await assign(trainingId, veli.id, 'instructor');
  await assign(trainingId, can.id, 'assistant');
  /** Kişinin bu eğitimdeki hakediş satırı (varsayılan: ilk eğitim). */
  const earningOf = async (userId: string, id = trainingId) =>
    (
      await t.db
        .select({ id: earnings.id })
        .from(earnings)
        .innerJoin(trainingStaff, eq(trainingStaff.id, earnings.trainingStaffId))
        .where(and(eq(earnings.userId, userId), eq(trainingStaff.trainingId, id)))
    )[0]!.id;
  const rate = (body: Record<string, unknown>) => organizer.client.post(`${base}/rates`, body);
  const approve = async (earningId: string, minutes: number, approved?: number) => {
    expect(
      (await organizer.client.post(`${base}/earnings/${earningId}/actual`, { actualMinutes: minutes }))
        .status,
    ).toBe(200);
    return organizer.client.post(
      `${base}/earnings/${earningId}/approve`,
      approved === undefined ? {} : { approvedMinutes: approved },
    );
  };
  return { event, organizer, ali, veli, can, base, trainingId, training, assign, earningOf, rate, approve };
}
const rowOf = async (id: string) => (await t.db.select().from(earnings).where(eq(earnings.id, id)))[0]!;

describe('tarife önceliği', () => {
  it('kişi+eğitim > kişi > eğitim > rol; kapsamında geçerli tarife yoksa onay reddedilir', async () => {
    const s = await seed();
    const aliEarning = await s.earningOf(s.ali.id);
    const noRate = await s.approve(aliEarning, 60);
    expect([noRate.status, noRate.body.error.code]).toEqual([409, 'INVALID_STATE']);
    expect(noRate.body.error.message).toContain('tarife');

    // Yalnızca rol tarifesi: eğitmenler saatte 100 TL.
    expect((await s.rate({ role: 'instructor', hourlyRateKurus: 10_000 })).status).toBe(201);
    // Aynı rolde, yalnızca bu eğitim: 200 TL.
    expect(
      (await s.rate({ role: 'instructor', trainingId: s.trainingId, hourlyRateKurus: 20_000 })).status,
    ).toBe(201);
    // Kişi (Ali): 300 TL.
    expect((await s.rate({ role: 'instructor', userId: s.ali.id, hourlyRateKurus: 30_000 })).status).toBe(
      201,
    );

    const ali = await s.approve(aliEarning, 60); // kişi tarifesi, eğitim tarifesinden önce gelir
    expect(ali.body).toMatchObject({ hourlyRateKurus: 30_000, amountKurus: 30_000 });
    const veli = await s.approve(await s.earningOf(s.veli.id), 60); // kişi tarifesi yok → eğitim tarifesi
    expect(veli.body).toMatchObject({ hourlyRateKurus: 20_000 });

    // Başka bir eğitimde Veli rol tarifesiyle ödenir; Ali yine kişi tarifesiyle.
    const second = await s.training('Blender', 2);
    await s.assign(second, s.veli.id, 'instructor');
    await s.assign(second, s.ali.id, 'instructor');
    const veliOnSecond = await s.earningOf(s.veli.id, second);
    const aliOnSecond = await s.earningOf(s.ali.id, second);
    expect((await s.approve(veliOnSecond, 60)).body.hourlyRateKurus).toBe(10_000);
    expect((await s.approve(aliOnSecond, 60)).body.hourlyRateKurus).toBe(30_000);

    // Kişi + eğitim en özel olandır.
    const third = await s.training('Godot', 2);
    await s.assign(third, s.ali.id, 'instructor');
    expect(
      (await s.rate({ role: 'instructor', userId: s.ali.id, trainingId: third, hourlyRateKurus: 50_000 }))
        .status,
    ).toBe(201);
    const aliThird = await s.earningOf(s.ali.id, third);
    expect((await s.approve(aliThird, 60)).body.hourlyRateKurus).toBe(50_000);

    // Yardımcının tarifesi ayrıdır: eğitmen tarifeleri ona uygulanmaz.
    const can = await s.approve(await s.earningOf(s.can.id), 60);
    expect([can.status, can.body.error.code]).toEqual([409, 'INVALID_STATE']);
  });

  it('tarife değişince eskisi silinmez, kapanır; yenisi eklenir; aynı ücret tekrar eklenemez', async () => {
    const s = await seed();
    const first = await s.rate({ role: 'instructor', hourlyRateKurus: 10_000 });
    const second = await s.rate({ role: 'instructor', hourlyRateKurus: 12_500 });
    expect([first.status, second.status]).toEqual([201, 201]);
    const same = await s.rate({ role: 'instructor', hourlyRateKurus: 12_500 });
    expect([same.status, same.body.error.code]).toEqual([409, 'INVALID_STATE']);

    const cards = await t.db.select().from(rateCards).where(eq(rateCards.eventId, s.event.id));
    expect(cards).toHaveLength(2);
    const old = cards.find((card) => card.id === first.body.id)!;
    expect(old).toMatchObject({ hourlyRateKurus: 10_000 });
    expect(old.retiredAt).not.toBeNull();
    expect(cards.find((card) => card.id === second.body.id)!.retiredAt).toBeNull();

    // Kişi tarifesi için kişinin etkinlikte o rolde olması gerekir.
    const stranger = await t.createUser();
    const wrong = await s.rate({ role: 'instructor', userId: stranger.id, hourlyRateKurus: 1 });
    expect(wrong.status).toBe(409);
    const asAssistant = await s.rate({ role: 'assistant', userId: s.ali.id, hourlyRateKurus: 1 });
    expect(asAssistant.status).toBe(409);
    const nobody = await s.rate({
      role: 'instructor',
      trainingId: '00000000-0000-4000-8000-000000000000',
      hourlyRateKurus: 1,
    });
    expect(nobody.status).toBe(404);
    expect((await s.rate({ role: 'instructor', hourlyRateKurus: -1 })).status).toBe(400);
    expect((await s.rate({ role: 'instructor', hourlyRateKurus: 1.5 })).status).toBe(400);

    // Yenisini koymadan kapatmak: silinmez, kapanır.
    const retired = await s.organizer.client.post(`${s.base}/rates/${second.body.id}/retire`);
    expect(retired.status).toBe(204);
    expect((await s.organizer.client.post(`${s.base}/rates/${second.body.id}/retire`)).status).toBe(409);
    expect(await t.db.select().from(rateCards).where(eq(rateCards.eventId, s.event.id))).toHaveLength(2);
    const list = (await s.organizer.client.get(`${s.base}/rates`)).body as { retiredAt: string | null }[];
    expect(list).toHaveLength(2);
    expect(list.every((card) => card.retiredAt !== null)).toBe(true);
    const audit = await t.db.select().from(auditLogs).where(eq(auditLogs.eventId, s.event.id));
    expect(audit.map((entry) => entry.action)).toEqual(
      expect.arrayContaining(['rate.created', 'rate.retired']),
    );
  });
});

describe('kabul testi 16: onaylı hakediş değişmez', () => {
  it('tarife sonradan değişse de onaylı satırın saatlik ücreti ve tutarı aynı kalır', async () => {
    const s = await seed();
    await s.rate({ role: 'instructor', hourlyRateKurus: 15_000 }); // 150 TL/saat
    const earningId = await s.earningOf(s.ali.id);
    expect(await rowOf(earningId)).toMatchObject({ plannedMinutes: 120, status: 'pending' });
    const approved = await s.approve(earningId, 120);
    expect(approved.status).toBe(200);
    expect(approved.body).toMatchObject({
      status: 'approved',
      approvedMinutes: 120,
      hourlyRateKurus: 15_000,
      amountKurus: 30_000,
      totalKurus: 30_000,
    });
    const before = await rowOf(earningId);

    await s.rate({ role: 'instructor', hourlyRateKurus: 40_000 });
    await s.rate({ role: 'instructor', userId: s.ali.id, hourlyRateKurus: 90_000 });
    const after = await rowOf(earningId);
    expect(after).toMatchObject({ hourlyRateKurus: 15_000, amountKurus: 30_000, approvedMinutes: 120 });
    expect(after.updatedAt).toEqual(before.updatedAt); // satıra hiç dokunulmadı
    expect((await s.organizer.client.get(`${s.base}/earnings/${earningId}`)).body.amountKurus).toBe(30_000);

    // Yeni onay yeni tarifeyi kullanır.
    const veli = await s.approve(await s.earningOf(s.veli.id), 120);
    expect(veli.body).toMatchObject({ hourlyRateKurus: 40_000, amountKurus: 80_000 });
  });

  it('onaylı satırda süre ve onay doğrudan değiştirilemez; onaysız satırda önce süre girilmelidir', async () => {
    const s = await seed();
    await s.rate({ role: 'instructor', hourlyRateKurus: 10_000 });
    const earningId = await s.earningOf(s.ali.id);
    const noActual = await s.organizer.client.post(`${s.base}/earnings/${earningId}/approve`, {});
    expect([noActual.status, noActual.body.error.code]).toEqual([409, 'INVALID_STATE']);
    for (const bad of [
      { actualMinutes: -5 },
      { actualMinutes: 1.5 },
      { actualMinutes: 999_999 },
      { actualMinutes: 'çok' },
    ]) {
      expect((await s.organizer.client.post(`${s.base}/earnings/${earningId}/actual`, bad)).status).toBe(400);
    }
    expect((await s.approve(earningId, 100, 90)).body).toMatchObject({
      actualMinutes: 100,
      approvedMinutes: 90,
      amountKurus: 15_000,
    });
    const again = await s.organizer.client.post(`${s.base}/earnings/${earningId}/approve`, {});
    expect([again.status, again.body.error.code]).toEqual([409, 'INVALID_STATE']);
    const edit = await s.organizer.client.post(`${s.base}/earnings/${earningId}/actual`, {
      actualMinutes: 10,
    });
    expect(edit.status).toBe(409);
    expect(await rowOf(earningId)).toMatchObject({ actualMinutes: 100, approvedMinutes: 90 });
  });

  it('tutar dakika × ücret ÷ 60, yarım kuruş yukarı yuvarlanır', async () => {
    const s = await seed();
    await s.rate({ role: 'instructor', hourlyRateKurus: 10_001 }); // 100,01 TL/saat
    const approved = await s.approve(await s.earningOf(s.ali.id), 90); // 15001,5 kuruş → 15002
    expect(approved.body.amountKurus).toBe(15_002);
    await s.rate({ role: 'instructor', userId: s.veli.id, hourlyRateKurus: 10_000 });
    const veli = await s.approve(await s.earningOf(s.veli.id), 1); // 166,67 kuruş → 167
    expect(veli.body.amountKurus).toBe(167);
  });
});

describe('kabul testi 17: düzeltme', () => {
  it('düzeltme gerekçe ister, fark ayrı satıra yazılır, denetim kaydı düşer; satırın kendisi değişmez', async () => {
    const s = await seed();
    await s.rate({ role: 'instructor', hourlyRateKurus: 12_000 }); // 120 TL/saat
    const earningId = await s.earningOf(s.ali.id);
    const approved = await s.approve(earningId, 120); // 240 TL
    expect(approved.body.amountKurus).toBe(24_000);
    const before = await rowOf(earningId);
    const url = `${s.base}/earnings/${earningId}/adjust`;

    const noReason = await s.organizer.client.post(url, { newMinutes: 150 });
    expect([noReason.status, noReason.body.error.code]).toEqual([400, 'VALIDATION_FAILED']);
    expect((await s.organizer.client.post(url, { newMinutes: 150, reason: 'abc' })).status).toBe(400);
    expect(await t.db.select().from(earningAdjustments)).toHaveLength(0);

    const first = await s.organizer.client.post(url, { newMinutes: 150, reason: 'Etkinlik 30 dakika uzadı' });
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({
      effectiveMinutes: 150,
      amountKurus: 24_000,
      adjustmentKurus: 6_000,
      totalKurus: 30_000,
    });
    const second = await s.organizer.client.post(url, { newMinutes: 90, reason: 'Sonradan kısaltıldı' });
    expect(second.body).toMatchObject({ effectiveMinutes: 90, adjustmentKurus: -6_000, totalKurus: 18_000 });
    const same = await s.organizer.client.post(url, { newMinutes: 90, reason: 'Aynı süre yine' });
    expect([same.status, same.body.error.code]).toEqual([409, 'INVALID_STATE']);

    const rows = await t.db
      .select()
      .from(earningAdjustments)
      .where(eq(earningAdjustments.earningId, earningId));
    expect(
      rows
        .map((row) => [row.previousMinutes, row.newMinutes, row.deltaKurus, row.reason, row.createdBy])
        .sort(),
    ).toEqual(
      [
        [120, 150, 6_000, 'Etkinlik 30 dakika uzadı', s.organizer.id],
        [150, 90, -12_000, 'Sonradan kısaltıldı', s.organizer.id],
      ].sort(),
    );
    const after = await rowOf(earningId);
    expect(after).toMatchObject({ approvedMinutes: 120, amountKurus: 24_000, hourlyRateKurus: 12_000 });
    expect(after.updatedAt).toEqual(before.updatedAt);

    const audit = await t.db.select().from(auditLogs).where(eq(auditLogs.entityId, earningId));
    const adjusted = audit.filter((entry) => entry.action === 'earning.adjusted');
    expect(adjusted).toHaveLength(2);
    expect(adjusted.map((entry) => entry.reason).sort()).toEqual([
      'Etkinlik 30 dakika uzadı',
      'Sonradan kısaltıldı',
    ]);
    expect(adjusted[0]!.details).toMatchObject({ userId: s.ali.id });
  });

  it('eğitmen, yardımcı ve katılımcı düzeltme yapamaz; onaysız satır düzeltilemez', async () => {
    const s = await seed();
    await s.rate({ role: 'instructor', hourlyRateKurus: 10_000 });
    const earningId = await s.earningOf(s.ali.id);
    const url = `${s.base}/earnings/${earningId}/adjust`;
    const pending = await s.organizer.client.post(url, { newMinutes: 10, reason: 'Henüz onaylanmadı' });
    expect([pending.status, pending.body.error.code]).toEqual([409, 'INVALID_STATE']);
    await s.approve(earningId, 60);
    const participant = await world.participant(s.event.id);
    for (const who of [s.ali, s.veli, s.can, participant]) {
      const response = await who.client.post(url, {
        newMinutes: 600,
        reason: 'Kendi hakedişimi artırıyorum',
      });
      expect(response.status).toBe(403);
      expect((await who.client.post(`${s.base}/earnings/${earningId}/approve`, {})).status).toBe(403);
      expect(
        (
          await who.client.post(`${s.base}/earnings/${earningId}/pay`, {
            paidAt: '2026-01-01',
            note: 'Ödendi',
          })
        ).status,
      ).toBe(403);
      expect(
        (await who.client.post(`${s.base}/rates`, { role: 'instructor', hourlyRateKurus: 1 })).status,
      ).toBe(403);
    }
    expect(
      await t.db.select().from(earningAdjustments).where(eq(earningAdjustments.earningId, earningId)),
    ).toHaveLength(0);
  });
});

describe('ödeme', () => {
  it('ödendi için tarih ve açıklama zorunlu; onaysız satır ödenmez; ödenmiş satır düzeltilebilir', async () => {
    const s = await seed();
    await s.rate({ role: 'instructor', hourlyRateKurus: 10_000 });
    const earningId = await s.earningOf(s.ali.id);
    const pay = (body: Record<string, unknown>) =>
      s.organizer.client.post(`${s.base}/earnings/${earningId}/pay`, body);
    const early = await pay({ paidAt: '2026-01-02', note: 'Havale yapıldı' });
    expect([early.status, early.body.error.code]).toEqual([409, 'INVALID_STATE']);
    await s.approve(earningId, 60);
    for (const bad of [
      {},
      { paidAt: '2026-01-02' },
      { note: 'Havale' },
      { paidAt: 'dün', note: 'Havale' },
      { paidAt: '2026-01-02', note: 'a' },
    ]) {
      expect((await pay(bad)).status, JSON.stringify(bad)).toBe(400);
    }
    const future = await pay({ paidAt: iso(30 * 24 * HOUR), note: 'Gelecekte' });
    expect([future.status, future.body.error.code]).toEqual([400, 'VALIDATION_FAILED']);

    const paid = await pay({ paidAt: '2026-01-02', note: 'Havale yapıldı, dekont 123' });
    expect(paid.status).toBe(200);
    expect(paid.body).toMatchObject({
      status: 'paid',
      paymentNote: 'Havale yapıldı, dekont 123',
      totalKurus: 10_000,
    });
    expect(new Date(paid.body.paidAt).toISOString()).toBe('2026-01-01T21:00:00.000Z'); // İstanbul gün başı
    expect((await pay({ paidAt: '2026-01-03', note: 'İkinci ödeme' })).status).toBe(409);

    const adjusted = await s.organizer.client.post(`${s.base}/earnings/${earningId}/adjust`, {
      newMinutes: 90,
      reason: 'Ödemeden sonra fark çıktı',
    });
    expect(adjusted.status).toBe(200);
    expect(adjusted.body).toMatchObject({ status: 'paid', adjustmentKurus: 5_000, totalKurus: 15_000 });
  });
});

describe('kabul testi 18: eğitmen yalnızca kendi hakedişini görür', () => {
  it('eğitmen listesinde yalnızca kendi satırı vardır; başkasınınki 404 döner', async () => {
    const s = await seed();
    await s.rate({ role: 'instructor', hourlyRateKurus: 10_000 });
    await s.rate({ role: 'assistant', hourlyRateKurus: 5_000 });
    const aliEarning = await s.earningOf(s.ali.id);
    const veliEarning = await s.earningOf(s.veli.id);
    await s.approve(aliEarning, 120);
    await s.approve(veliEarning, 60);

    const mine = await s.ali.client.get(`${s.base}/earnings`);
    expect(mine.status).toBe(200);
    expect(mine.body).toMatchObject({ scope: 'mine', totalKurus: 20_000, people: [] });
    expect(mine.body.items.map((item: { userId: string }) => item.userId)).toEqual([s.ali.id]);
    expect(JSON.stringify(mine.body)).not.toContain('Eğitmen Veli');

    expect((await s.ali.client.get(`${s.base}/earnings/${aliEarning}`)).status).toBe(200);
    const others = await s.ali.client.get(`${s.base}/earnings/${veliEarning}`);
    expect([others.status, others.body.error.code]).toEqual([404, 'NOT_FOUND']);
    const missing = await s.ali.client.get(`${s.base}/earnings/00000000-0000-4000-8000-000000000000`);
    expect(missing.status).toBe(404);
    // Yardımcı da yalnızca kendini görür.
    const assistant = await s.can.client.get(`${s.base}/earnings`);
    expect(assistant.body.items.map((item: { userId: string }) => item.userId)).toEqual([s.can.id]);
    expect((await s.can.client.get(`${s.base}/earnings/${aliEarning}`)).status).toBe(404);

    const all = await s.organizer.client.get(`${s.base}/earnings`);
    expect(all.body).toMatchObject({ scope: 'all', totalKurus: 30_000 });
    expect(all.body.items).toHaveLength(3);
    expect(
      all.body.people.map((person: { name: string; totalKurus: number }) => [person.name, person.totalKurus]),
    ).toEqual([
      ['Eğitmen Ali', 20_000],
      ['Eğitmen Veli', 10_000],
      ['Yardımcı Can', 0],
    ]);
  });

  it('katılımcı, jüri ve başka etkinliğin organizatörü hakedişe giremez; başka etkinliğin yolundan satır bulunamaz', async () => {
    const s = await seed();
    const earningId = await s.earningOf(s.ali.id);
    const participant = await world.participant(s.event.id);
    const jury = await world.member(s.event.id, 'jury');
    const foreignEvent = await world.event();
    const foreign = await world.member(foreignEvent.id, 'organizer');
    for (const who of [participant, jury, foreign]) {
      expect((await who.client.get(`${s.base}/earnings`)).status).toBe(403);
      expect((await who.client.get(`${s.base}/earnings/${earningId}`)).status).toBe(403);
      expect((await who.client.get(`${s.base}/earnings/export.csv`)).status).toBe(403);
      expect((await who.client.get(`${s.base}/rates`)).status).toBe(403);
    }
    const crossEvent = await foreign.client.get(`/api/events/${foreignEvent.id}/earnings/${earningId}`);
    expect(crossEvent.status).toBe(404);
    expect(
      (await foreign.client.post(`/api/events/${foreignEvent.id}/earnings/${earningId}/approve`, {})).status,
    ).toBe(404);
    // Eğitmenler tarifeleri ve CSV'yi de göremez.
    for (const path of ['rates', 'earnings/export.csv'])
      expect((await s.ali.client.get(`${s.base}/${path}`)).status).toBe(403);
  });
});

describe('toplamlar tek kaynaktan', () => {
  const parseCsv = (text: string) =>
    text
      .replace(/^\uFEFF/, '')
      .trim()
      .split('\r\n')
      .map((line) => line.split(';').map((cell) => cell.replace(/^"|"$/g, '').replaceAll('""', '"')));
  const toKurus = (text: string) => Math.round(Number(text.replace(',', '.')) * 100);

  it('CSV toplamı, kişi toplamlarının toplamına ve etkinlik maliyetine eşittir; formül enjeksiyonu engellenir', async () => {
    const s = await seed();
    await s.rate({ role: 'instructor', hourlyRateKurus: 12_345 });
    await s.rate({ role: 'assistant', hourlyRateKurus: 6_000 });
    const second = await s.training('Blender', 3);
    await s.assign(second, s.ali.id, 'instructor');
    const a = await s.earningOf(s.ali.id);
    const b = await s.earningOf(s.veli.id);
    const c = await s.earningOf(s.can.id);
    await s.approve(a, 120);
    await s.approve(b, 95);
    await s.approve(c, 77);
    // Ali'nin ikinci eğitimdeki satırı onaysız kalır: borç sayılmaz.
    await s.organizer.client.post(`${s.base}/earnings/${b}/adjust`, {
      newMinutes: 100,
      reason: 'Beş dakika fark',
    });
    await s.organizer.client.post(`${s.base}/earnings/${a}/adjust`, { newMinutes: 100, reason: 'Kısaltma' });
    await s.organizer.client.post(`${s.base}/earnings/${c}/pay`, { paidAt: '2026-01-02', note: 'Havale' });

    const listing = (await s.organizer.client.get(`${s.base}/earnings`)).body;
    const fromPeople = listing.people.reduce(
      (sum: number, person: { totalKurus: number }) => sum + person.totalKurus,
      0,
    );
    const fromRows = listing.items.reduce(
      (sum: number, item: { totalKurus: number }) => sum + item.totalKurus,
      0,
    );
    expect(listing.totalKurus).toBe(fromPeople);
    expect(listing.totalKurus).toBe(fromRows);
    expect(listing.totalKurus).toBeGreaterThan(0);

    const csv = await s.organizer.client.get(`${s.base}/earnings/export.csv`);
    expect(csv.status).toBe(200);
    expect(csv.headers.get('content-type')).toContain('text/csv');
    expect(csv.headers.get('content-disposition')).toMatch(/^attachment;/);
    expect(csv.headers.get('x-content-type-options')).toBe('nosniff');
    const raw = csv.bytes.toString('utf8');
    expect(raw.startsWith('\uFEFF')).toBe(true);
    const table = parseCsv(raw);
    const header = table[0]!;
    const totalColumn = header.indexOf('Toplam (TL)');
    const body = table.slice(1, -1);
    const last = table.at(-1)!;
    expect(body).toHaveLength(listing.items.length);
    expect(last[0]).toBe('TOPLAM');
    const csvSum = body.reduce((sum, row) => sum + toKurus(row[totalColumn]!), 0);
    expect(csvSum).toBe(listing.totalKurus);
    expect(toKurus(last[totalColumn]!)).toBe(listing.totalKurus);

    const audit = await t.db.select().from(auditLogs).where(eq(auditLogs.eventId, s.event.id));
    expect(audit.some((entry) => entry.action === 'earnings.exported')).toBe(true);
  });

  it("adı = ile başlayan kişi CSV'de formül olarak çalışmaz", async () => {
    const s = await seed();
    const evil = await world.member(s.event.id, 'instructor', '=HYPERLINK("https://kotu.test";"tıkla")');
    await s.assign(s.trainingId, evil.id, 'instructor');
    const csv = (await s.organizer.client.get(`${s.base}/earnings/export.csv`)).bytes.toString('utf8');
    expect(csv).toContain(`"'=HYPERLINK(""https://kotu.test"";""tıkla"")"`);
    expect(csv).not.toMatch(/(^|;)"=HYPERLINK/m);
  });
});

describe('eşzamanlı istekler', () => {
  it('aynı satırı aynı anda iki kez onaylamak tek onay bırakır', async () => {
    const s = await seed();
    await s.rate({ role: 'instructor', hourlyRateKurus: 10_000 });
    const earningId = await s.earningOf(s.ali.id);
    await s.organizer.client.post(`${s.base}/earnings/${earningId}/actual`, { actualMinutes: 60 });
    const results = await Promise.all([
      s.organizer.client.post(`${s.base}/earnings/${earningId}/approve`, {}),
      s.organizer.client.post(`${s.base}/earnings/${earningId}/approve`, {}),
    ]);
    expect(results.map((result) => result.status).sort()).toEqual([200, 409]);
    const audit = await t.db.select().from(auditLogs).where(eq(auditLogs.entityId, earningId));
    expect(audit.filter((entry) => entry.action === 'earning.approved')).toHaveLength(1);
  });

  it('aynı anda gelen düzeltmeler sırayla zincirlenir; toplam son sürenin tutarına eşit kalır', async () => {
    const s = await seed();
    await s.rate({ role: 'instructor', hourlyRateKurus: 12_000 });
    const earningId = await s.earningOf(s.ali.id);
    await s.approve(earningId, 60);
    const url = `${s.base}/earnings/${earningId}/adjust`;
    const results = await Promise.all([
      s.organizer.client.post(url, { newMinutes: 90, reason: 'Birinci düzeltme' }),
      s.organizer.client.post(url, { newMinutes: 120, reason: 'İkinci düzeltme' }),
    ]);
    expect(results.map((result) => result.status)).toEqual([200, 200]);
    const rows = await t.db
      .select()
      .from(earningAdjustments)
      .where(eq(earningAdjustments.earningId, earningId));
    expect(rows).toHaveLength(2);
    const [first, second] = rows.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
    expect(second!.previousMinutes).toBe(first!.newMinutes); // zincir kopmaz
    const entry = (await s.organizer.client.get(`${s.base}/earnings/${earningId}`)).body;
    expect(entry.totalKurus).toBe((entry.effectiveMinutes * 12_000) / 60);
  });

  it('aynı kapsamda aynı anda iki tarife eklenirse tek geçerli tarife kalır', async () => {
    const s = await seed();
    const results = await Promise.all([
      s.rate({ role: 'instructor', hourlyRateKurus: 10_000 }),
      s.rate({ role: 'instructor', hourlyRateKurus: 20_000 }),
    ]);
    expect(results.map((result) => result.status)).toEqual([201, 201]);
    const active = (await t.db.select().from(rateCards).where(eq(rateCards.eventId, s.event.id))).filter(
      (card) => card.retiredAt === null,
    );
    expect(active).toHaveLength(1);
  });
});
