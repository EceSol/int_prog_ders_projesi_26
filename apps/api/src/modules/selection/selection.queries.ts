import type { ApplicationStatus, Category } from '@gamejam/shared';
import { sql } from 'drizzle-orm';
import type { DbOrTx } from '../../db/client.js';

/** Bir başvurunun, verilen ölçüt sürümüyle ne kadar değerlendirildiği. */
export type CandidateProgress = {
  applicationId: string;
  number: number;
  fullName: string | null;
  category: Category | null;
  status: ApplicationStatus;
  /** Yer tutan atama sayısı: gönderilmiş puanlar ile hâlâ puanlayabilen kişilerin bekleyen atamaları. */
  assigned: number;
  /** Gönderilmiş puan sayısı. */
  submitted: number;
};

/**
 * Seçim sürecindeki başvuruların atama ve puan durumu. setId boşsa (aktif küme yok) hepsi sıfırdır.
 * Yalnızca verilen ölçüt sürümüne ait atamalar sayılır: eski sürümle verilmiş puanlar sayıya girmez.
 */
export async function loadProgress(
  db: DbOrTx,
  eventId: string,
  setId: string | null,
  statuses: readonly ApplicationStatus[] = ['verified', 'in_review'],
): Promise<CandidateProgress[]> {
  const list = sql.join(
    statuses.map((status) => sql`${status}`),
    sql`, `,
  );
  const { rows } = await db.execute<CandidateProgress>(sql`
    select a.id as "applicationId", a.number, a.full_name as "fullName", a.category, a.status,
      (count(ea.id) filter (where ea.status = 'submitted' or (ea.status = 'pending' and exists (
        select 1 from event_roles er join users u on u.id = er.user_id
        where er.event_id = ea.event_id and er.user_id = ea.evaluator_id
          and er.role = 'organizer' and u.status = 'active'))))::int as assigned,
      (count(ea.id) filter (where ea.status = 'submitted'))::int as submitted
    from applications a
    left join evaluator_assignments ea
      on ea.application_id = a.id and ea.criteria_set_id = ${setId}
    where a.event_id = ${eventId} and a.status in (${list})
    group by a.id
    order by a.number
  `);
  return rows;
}
