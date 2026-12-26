import type { EventReport, EventReportQuery, ReportCount } from '@gamejam/shared';
import { and, asc, eq, isNotNull, or, sql } from 'drizzle-orm';
import type { DbOrTx } from '../../db/client.js';
import { applications, departments, faculties } from '../../db/schema/index.js';
import { hadPreviousRejection } from '../selection/previous-rejection.js';
import {
  acceptedApplication,
  countWhere,
  rejectedApplication,
  submittedApplication,
} from './report-counts.js';

export async function applicationReport(db: DbOrTx, event: EventReport['event'], filter: EventReportQuery) {
  const rows = await db
    .select({
      status: applications.status,
      category: applications.category,
      classYear: applications.classYear,
      faculty: faculties.name,
      department: departments.name,
      drafts: countWhere(eq(applications.status, 'draft')),
      submitted: countWhere(submittedApplication),
      accepted: countWhere(acceptedApplication),
      rejected: countWhere(rejectedApplication),
      reapplicants: countWhere(
        sql`${submittedApplication} and ${hadPreviousRejection(db, event.id, event.year - 1)}`,
      ),
    })
    .from(applications)
    .leftJoin(faculties, eq(faculties.id, applications.facultyId))
    .leftJoin(departments, eq(departments.id, applications.departmentId))
    .where(
      and(
        eq(applications.eventId, event.id),
        or(eq(applications.status, 'draft'), isNotNull(applications.submittedAt)),
        filter.category ? eq(applications.category, filter.category) : undefined,
        filter.facultyId ? eq(applications.facultyId, filter.facultyId) : undefined,
      ),
    )
    .groupBy(
      applications.status,
      applications.category,
      applications.classYear,
      faculties.name,
      departments.name,
    )
    .orderBy(asc(faculties.name), asc(departments.name));

  const result: EventReport['applications'] = {
    total: 0,
    drafts: 0,
    accepted: 0,
    rejected: 0,
    reapplicants: 0,
    byStatus: {},
    byCategory: { programmer: 0, designer: 0 },
    byFaculty: [],
    byDepartment: [],
    byClassYear: [],
  };
  const byFaculty = new Map<string, number>();
  const byDepartment = new Map<string, number>();
  const byClassYear = new Map<number, number>();
  for (const row of rows) {
    result.drafts += row.drafts;
    if (row.status === 'draft' || row.submitted === 0) continue;
    result.total += row.submitted;
    result.accepted += row.accepted;
    result.rejected += row.rejected;
    result.reapplicants += row.reapplicants;
    result.byStatus[row.status] = (result.byStatus[row.status] ?? 0) + row.submitted;
    if (row.category) result.byCategory[row.category] += row.submitted;
    if (row.faculty) byFaculty.set(row.faculty, (byFaculty.get(row.faculty) ?? 0) + row.submitted);
    if (row.department) {
      const label = row.faculty ? `${row.department} (${row.faculty})` : row.department;
      byDepartment.set(label, (byDepartment.get(label) ?? 0) + row.submitted);
    }
    if (row.classYear !== null)
      byClassYear.set(row.classYear, (byClassYear.get(row.classYear) ?? 0) + row.submitted);
  }
  const distribution = (counts: Map<string, number>): ReportCount[] =>
    [...counts]
      .sort(([left], [right]) => left.localeCompare(right, 'tr'))
      .map(([label, count]) => ({ label, count }));
  result.byFaculty = distribution(byFaculty);
  result.byDepartment = distribution(byDepartment);
  result.byClassYear = [...byClassYear]
    .sort(([left], [right]) => left - right)
    .map(([year, count]) => ({ year, count }));
  return result;
}
