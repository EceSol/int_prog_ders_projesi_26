import type { ApplicationStatus } from '@gamejam/shared';
import { and, eq, exists, inArray, isNotNull, ne, notExists, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { DbOrTx } from '../../db/client.js';
import { applications, events, invitations } from '../../db/schema/index.js';

/**
 * "Önceki yıl reddedildi" kuralının TEK kaynağı. Sıralama, liste ekranı, başvuru modülü ve testler bunu kullanır.
 *
 * Aynı (normalize) öğrenci numarasıyla BAŞKA bir etkinlikte şu durumlardan birine düşmüş kişi sayılır:
 *  - 'rejected' ve 'quota_filled': seçimde elendi ya da yedekte kalıp yer çıkmadı;
 *  - 'expired' ve davet e-postası hiç gönderilememiş (invitations.sent_at boş): kişi daveti hiç göremedi, yeri boşa gitti.
 * 'ineligible', 'declined', 'withdrawn', 'left', 'cancelled' sayılmaz: bunlar seçim sonucu değil, kişinin ya da
 * koşulların kararıdır.
 */
export const PREVIOUS_REJECTION_STATUSES = [
  'rejected',
  'quota_filled',
] as const satisfies readonly ApplicationStatus[];

/** Dış sorgudaki başvurunun önceki ret kaydı. Rapor bunu etkinlik yılıyla sınırlar. */
export function hadPreviousRejection(db: DbOrTx, eventId: string, year?: number) {
  const past = alias(applications, 'past_application');
  return exists(
    db
      .select({ one: sql`1` })
      .from(past)
      .where(
        and(
          eq(past.studentNo, applications.studentNo),
          ne(past.eventId, eventId),
          year === undefined
            ? undefined
            : inArray(past.eventId, db.select({ id: events.id }).from(events).where(eq(events.year, year))),
          or(
            inArray(past.status, [...PREVIOUS_REJECTION_STATUSES]),
            and(
              eq(past.status, 'expired'),
              notExists(
                db
                  .select({ one: sql`1` })
                  .from(invitations)
                  .where(and(eq(invitations.applicationId, past.id), isNotNull(invitations.sentAt))),
              ),
            ),
          ),
        ),
      ),
  );
}

/** Verilen başvurulardan hangilerinin sahibi önceki bir etkinlikte reddedilmiş: başvuru kimlikleri döner. */
export async function findPreviousRejections(
  db: DbOrTx,
  eventId: string,
  applicationIds?: readonly string[],
): Promise<Set<string>> {
  if (applicationIds?.length === 0) return new Set();
  const rows = await db
    .select({ id: applications.id })
    .from(applications)
    .where(
      and(
        eq(applications.eventId, eventId),
        isNotNull(applications.studentNo),
        applicationIds ? inArray(applications.id, [...applicationIds]) : undefined,
        hadPreviousRejection(db, eventId),
      ),
    );
  return new Set(rows.map((row) => row.id));
}

export async function isPreviouslyRejected(db: DbOrTx, eventId: string, applicationId: string) {
  return (await findPreviousRejections(db, eventId, [applicationId])).has(applicationId);
}
