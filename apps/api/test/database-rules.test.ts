import type { ThemeTokens } from '@gamejam/shared';
import { eq, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { findPgError } from '../src/common/errors/pg-error.js';
import {
  applications,
  auditLogs,
  categoryQuotas,
  criteriaSets,
  earnings,
  evaluatorAssignments,
  themeVersions,
  trainings,
  trainingStaff,
} from '../src/db/schema/index.js';
import { createTestApp, type TestApp } from './support/app.js';

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());

/** Sorgunun veritabanı tarafından hangi kuralla reddedildiğini döndürür. */
async function violation(query: PromiseLike<unknown>) {
  try {
    await query;
  } catch (error) {
    const pgError = findPgError(error);
    return pgError?.constraint ?? pgError?.code;
  }
  return 'reddedilmedi';
}

const RESTRICT = '23001';

describe('veritabanı kuralları (uygulama kodundan bağımsız)', () => {
  it('denetim kaydı değiştirilemez, silinemez, boşaltılamaz', async () => {
    await t.db.insert(auditLogs).values({ action: 'test.kayit', entityType: 'test' });
    expect(await violation(t.db.update(auditLogs).set({ action: 'degisti' }))).toBe(RESTRICT);
    expect(await violation(t.db.delete(auditLogs))).toBe(RESTRICT);
  });

  it('geçmiş tabloları toplu komutla da boşaltılamaz', async () => {
    const tables = [
      'audit_logs',
      'theme_versions',
      'application_status_history',
      'earning_adjustments',
      'attendance_changes',
      'event_archives',
      'earnings',
    ];
    for (const table of tables) {
      const truncate = t.db.execute(sql`truncate ${sql.identifier(table)} cascade`);
      expect(await violation(truncate), table).toBe(RESTRICT);
    }
  });

  it('tema sürümü oluştuktan sonra değiştirilemez', async () => {
    const event = await t.createEvent();
    const tokens: ThemeTokens = {
      primary: '#111111',
      accent: '#222222',
      background: '#333333',
      font: 'system',
      layout: 'classic',
      sections: [],
    };
    await t.db.insert(themeVersions).values({ eventId: event.id, version: 1, tokens });
    expect(await violation(t.db.update(themeVersions).set({ version: 2 }))).toBe(RESTRICT);
  });

  it('aynı etkinliğe aynı kişi ya da aynı öğrenci no ile ikinci başvuru yazılamaz', async () => {
    const event = await t.createEvent();
    const [first, second] = [await t.createUser(), await t.createUser()];
    const apply = (userId: string, studentNo: string) =>
      t.db
        .insert(applications)
        .values({ eventId: event.id, applicantId: userId, email: 'a@ornek.test', studentNo });
    expect(await violation(apply(first.id, '202600000001'))).toBe('reddedilmedi');
    expect(await violation(apply(first.id, '202600000002'))).toBe('applications_event_applicant_key');
    expect(await violation(apply(second.id, '202600000001'))).toBe('applications_event_student_no_key');
  });

  it('eksik başvuru "gönderildi" durumuna geçemez', async () => {
    const event = await t.createEvent();
    const user = await t.createUser();
    const insert = t.db
      .insert(applications)
      .values({ eventId: event.id, applicantId: user.id, email: user.email, status: 'submitted' });
    expect(await violation(insert)).toBe('applications_complete_check');
  });

  it('dolu yer sayısı kontenjanı aşamaz', async () => {
    const event = await t.createEvent();
    const insert = t.db
      .insert(categoryQuotas)
      .values({ eventId: event.id, category: 'designer', capacity: 8, occupied: 9 });
    expect(await violation(insert)).toBe('category_quotas_occupied_check');
  });

  it('bir etkinliğin kaydı başka etkinliğin kaydına bağlanamaz', async () => {
    const [first, second] = [await t.createEvent(), await t.createEvent()];
    const user = await t.createUser();
    const [applicationId, criteriaSetId] = [randomUUID(), randomUUID()];
    await t.db
      .insert(applications)
      .values({ id: applicationId, eventId: first.id, applicantId: user.id, email: user.email });
    await t.db
      .insert(criteriaSets)
      .values({ id: criteriaSetId, eventId: second.id, kind: 'selection', version: 1 });
    const insert = t.db
      .insert(evaluatorAssignments)
      .values({ eventId: second.id, applicationId, evaluatorId: user.id, criteriaSetId });
    expect(await violation(insert)).toBe('evaluator_assignments_application_fk');
  });

  it('onaylı hakedişin tutarı değişmez ve silinmez, yalnızca "ödendi" yapılabilir', async () => {
    const event = await t.createEvent();
    const user = await t.createUser();
    const [trainingId, staffId, earningId] = [randomUUID(), randomUUID(), randomUUID()];
    const startsAt = new Date('2026-12-01T09:00:00Z');
    const endsAt = new Date('2026-12-01T11:00:00Z');
    await t.db
      .insert(trainings)
      .values({ id: trainingId, eventId: event.id, title: 'Unity', startsAt, endsAt });
    await t.db
      .insert(trainingStaff)
      .values({ id: staffId, eventId: event.id, trainingId, userId: user.id, role: 'instructor' });
    await t.db.insert(earnings).values({
      id: earningId,
      eventId: event.id,
      trainingStaffId: staffId,
      userId: user.id,
      plannedMinutes: 120,
      approvedMinutes: 120,
      hourlyRateKurus: 50_000,
      amountKurus: 100_000,
      status: 'approved',
      approvedBy: user.id,
      approvedAt: new Date(),
    });
    const update = (values: Partial<typeof earnings.$inferInsert>) =>
      violation(t.db.update(earnings).set(values).where(eq(earnings.id, earningId)));
    expect(await update({ amountKurus: 1 })).toBe(RESTRICT);
    expect(await update({ approvedMinutes: 60 })).toBe(RESTRICT);
    expect(await update({ status: 'pending' })).toBe(RESTRICT);
    expect(await update({ approvedAt: new Date(0) })).toBe(RESTRICT);
    expect(await violation(t.db.delete(earnings).where(eq(earnings.id, earningId)))).toBe(RESTRICT);
    expect(await update({ status: 'paid', paidAt: new Date() })).toBe('reddedilmedi');
    expect(await update({ paidAt: new Date(0) })).toBe(RESTRICT);
  });
});
