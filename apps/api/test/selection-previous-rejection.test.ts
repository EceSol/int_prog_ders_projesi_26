import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { findPreviousRejections, isPreviouslyRejected } from '../src/modules/selection/previous-rejection.js';
import { createTestApp, type TestApp } from './support/app.js';
import {
  assignmentOf,
  createApplication,
  createInvitation,
  setupSelection,
  submitScores,
} from './support/selection-fixtures.js';

/**
 * Kabul testi 03: "önceki yıl reddedildi" kuralının her satırı.
 * Aynı öğrenci numarasıyla BAŞKA etkinlikte: rejected, quota_filled, davet e-postası gönderilmemiş expired sayılır;
 * ineligible, declined, withdrawn, left, cancelled, gönderilmiş davetli expired sayılmaz.
 */

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());

type Past = {
  status:
    'rejected' | 'quota_filled' | 'ineligible' | 'declined' | 'withdrawn' | 'left' | 'cancelled' | 'expired';
  invitation?: 'sent' | 'unsent';
};

const TABLE: { name: string; past: Past; counts: boolean }[] = [
  { name: 'rejected (elendi)', past: { status: 'rejected' }, counts: true },
  { name: 'quota_filled (yedekte kaldı, yer çıkmadı)', past: { status: 'quota_filled' }, counts: true },
  { name: 'expired, davet gönderilememiş', past: { status: 'expired', invitation: 'unsent' }, counts: true },
  { name: 'expired, hiç davet kaydı yok', past: { status: 'expired' }, counts: true },
  {
    name: 'expired, davet e-postası gönderilmiş',
    past: { status: 'expired', invitation: 'sent' },
    counts: false,
  },
  { name: 'ineligible (şartları sağlamıyor)', past: { status: 'ineligible' }, counts: false },
  { name: 'declined (davete kendisi hayır dedi)', past: { status: 'declined' }, counts: false },
  { name: 'withdrawn (başvurusunu geri çekti)', past: { status: 'withdrawn' }, counts: false },
  { name: 'left (kamptan ayrıldı)', past: { status: 'left' }, counts: false },
  { name: 'cancelled (iptal edildi)', past: { status: 'cancelled' }, counts: false },
];

describe('önceki ret kuralı', () => {
  let counter = 0;
  const nextStudentNo = () => String(40_000_000 + counter++);

  for (const row of TABLE) {
    it(`${row.name}: ${row.counts ? 'sayılır' : 'sayılmaz'}`, async () => {
      const studentNo = nextStudentNo();
      const past = await t.createEvent();
      const current = await t.createEvent();
      const old = await createApplication(t, past.id, { status: row.past.status, studentNo });
      if (row.past.invitation)
        await createInvitation(t, past.id, old.id, { sent: row.past.invitation === 'sent' });
      const now = await createApplication(t, current.id, { studentNo });

      expect(await isPreviouslyRejected(t.db, current.id, now.id)).toBe(row.counts);
      expect((await findPreviousRejections(t.db, current.id, [now.id])).has(now.id)).toBe(row.counts);
      expect((await findPreviousRejections(t.db, current.id)).has(now.id)).toBe(row.counts);
    });
  }

  it('aynı etkinlikteki ret sayılmaz', async () => {
    const studentNo = nextStudentNo();
    const event = await t.createEvent();
    await createApplication(t, event.id, { status: 'rejected', studentNo });
    const other = await createApplication(t, event.id, { studentNo: nextStudentNo() });
    expect(await findPreviousRejections(t.db, event.id)).toEqual(new Set());
    expect(await isPreviouslyRejected(t.db, event.id, other.id)).toBe(false);
  });

  it('başka öğrenci numarasındaki ret sayılmaz', async () => {
    const past = await t.createEvent();
    const current = await t.createEvent();
    await createApplication(t, past.id, { status: 'rejected', studentNo: nextStudentNo() });
    const now = await createApplication(t, current.id, { studentNo: nextStudentNo() });
    expect(await isPreviouslyRejected(t.db, current.id, now.id)).toBe(false);
  });

  it('başka bir etkinliğin başvurusu sorulan etkinlik için sayılmaz (etkinlik sınırı)', async () => {
    const studentNo = nextStudentNo();
    const past = await t.createEvent();
    const current = await t.createEvent();
    const third = await t.createEvent();
    await createApplication(t, past.id, { status: 'rejected', studentNo });
    const inThird = await createApplication(t, third.id, { studentNo });
    expect(await isPreviouslyRejected(t.db, current.id, inThird.id)).toBe(false);
    expect(await isPreviouslyRejected(t.db, third.id, inThird.id)).toBe(true);
  });

  it('boş kimlik listesi sorguya gitmeden boş döner', async () => {
    const event = await t.createEvent();
    expect(await findPreviousRejections(t.db, event.id, [])).toEqual(new Set());
  });

  it('sıralamada tek kural kaynağı kullanılır: yalnızca sayılan durumlar +puan alır', async () => {
    const world = await setupSelection(t, {
      organizers: 2,
      capacity: { programmer: [9, 0], designer: [1, 0] },
    });
    const past = await t.createEvent();
    const people: { counts: boolean; application: Awaited<ReturnType<typeof createApplication>> }[] = [];
    for (const row of TABLE) {
      const studentNo = nextStudentNo();
      const old = await createApplication(t, past.id, { status: row.past.status, studentNo });
      if (row.past.invitation)
        await createInvitation(t, past.id, old.id, { sent: row.past.invitation === 'sent' });
      people.push({
        counts: row.counts,
        application: await createApplication(t, world.event.id, { studentNo }),
      });
    }
    const set = world.set;
    const [a, b] = world.organizers as [(typeof world.organizers)[number], (typeof world.organizers)[number]];
    await a.client.post(`/api/events/${world.event.id}/assignments/auto`);
    for (const { application } of people) {
      for (const organizer of [a, b]) {
        const assignment = (await assignmentOf(t, application.id, organizer.id))!;
        expect((await submitScores(organizer.client, world.event.id, assignment.id, set, 5)).status).toBe(
          204,
        );
      }
    }
    const created = await a.client.post(`/api/events/${world.event.id}/selection-lists`, {});
    const list = await a.client.get(`/api/events/${world.event.id}/selection-lists/${created.body.id}`);
    for (const { counts, application } of people) {
      const entry = list.body.entries.find(
        (row: { applicationId: string }) => row.applicationId === application.id,
      );
      expect(entry.breakdown.previousRejection).toBe(counts ? 1 : 0);
      expect(entry.score).toBe(counts ? 55 : 50);
    }
  });
});
