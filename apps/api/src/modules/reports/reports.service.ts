import type {
  AdminReportItem,
  AdminReportsQuery,
  EventReport,
  EventReportQuery,
  Page,
} from '@gamejam/shared';
import { Inject, Injectable } from '@nestjs/common';
import { and, asc, count, desc, eq, inArray, sql } from 'drizzle-orm';
import { Readable } from 'node:stream';
import type { Actor, EventContext } from '../../common/access/access.js';
import { AuditService } from '../../common/audit/audit.service.js';
import { notFound } from '../../common/errors/app-error.js';
import { databaseNow } from '../../common/time.js';
import { DB, type Db, type DbOrTx } from '../../db/client.js';
import {
  applications,
  awards,
  criteriaSets,
  events,
  faculties,
  gameVersions,
  juryEvaluations,
} from '../../db/schema/index.js';
import { AttendanceService } from '../attendance/attendance.service.js';
import { JURY_KIND, readResultsClock } from '../jury/jury.helpers.js';
import { readBudget } from '../resources/budget-read.js';
import { applicationReport } from './application-report.js';
import {
  acceptedApplication,
  competitionByEvent,
  countWhere,
  earningsByEvent,
  emptyCompetition,
  emptyEarnings,
  submittedApplication,
  trainingMinutes,
} from './report-counts.js';
import { reportCsv, reportPdf } from './report-export.js';

const snapshot = { isolationLevel: 'repeatable read', accessMode: 'read only' } as const;
const eventFields = { id: events.id, name: events.name, year: events.year, status: events.status };

@Injectable()
export class ReportsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly attendance: AttendanceService,
    private readonly audit: AuditService,
  ) {}

  eventReport(context: EventContext, filter: EventReportQuery): Promise<EventReport> {
    return this.db.transaction(async (db) => {
      const [event] = await db.select(eventFields).from(events).where(eq(events.id, context.id));
      if (!event) throw notFound('Etkinlik');
      const ids = [event.id];
      const now = await databaseNow(db);
      const [applications, facultyOptions, duration, attendance, earnings, competition, jury] =
        await Promise.all([
          applicationReport(db, event, filter),
          db.select({ id: faculties.id, name: faculties.name }).from(faculties).orderBy(asc(faculties.name)),
          trainingMinutes(db, event.id),
          this.attendance.statistics(db, ids, now),
          earningsByEvent(db, ids),
          competitionByEvent(db, ids),
          this.juryReport(db, event.id),
        ]);
      const participation = attendance.get(event.id);
      const ledger = earnings.get(event.id) ?? emptyEarnings();
      const { totals, distribution } = await readBudget(db, event.id, ledger);
      return {
        event,
        generatedAt: now.toISOString(),
        filters: {
          category: filter.category ?? null,
          faculty: filter.facultyId
            ? (facultyOptions.find((faculty) => faculty.id === filter.facultyId)?.name ?? 'Seçilen fakülte')
            : null,
        },
        facultyOptions,
        applications,
        training: {
          ...duration,
          attendanceRate: participation?.rate ?? null,
          belowThreshold: participation?.below ?? 0,
        },
        earnings: ledger,
        budget: { totals, distribution },
        competition: competition.get(event.id) ?? emptyCompetition(),
        jury,
      };
    }, snapshot);
  }

  comparison(query: AdminReportsQuery): Promise<Page<AdminReportItem>> {
    return this.db.transaction(async (db) => {
      const { page, pageSize, year } = query;
      const filter = year === undefined ? undefined : eq(events.year, year);
      const [base, totals] = await Promise.all([
        db
          .select(eventFields)
          .from(events)
          .where(filter)
          .orderBy(desc(events.year), asc(events.name), asc(events.id))
          .limit(pageSize)
          .offset((page - 1) * pageSize),
        db.select({ total: count() }).from(events).where(filter),
      ]);
      const ids = base.map(({ id }) => id);
      const now = await databaseNow(db);
      const [applicationsByEvent, attendance, earnings, competition] = await Promise.all([
        db
          .select({
            eventId: applications.eventId,
            total: count(),
            accepted: countWhere(acceptedApplication),
          })
          .from(applications)
          .where(and(inArray(applications.eventId, ids), submittedApplication))
          .groupBy(applications.eventId),
        this.attendance.statistics(db, ids, now),
        earningsByEvent(db, ids),
        competitionByEvent(db, ids),
      ]);
      const applicationsById = new Map(applicationsByEvent.map((row) => [row.eventId, row]));
      const items = base.map((event) => {
        const applications = applicationsById.get(event.id);
        const participation = attendance.get(event.id);
        const contest = competition.get(event.id);
        return {
          ...event,
          applications: applications?.total ?? 0,
          acceptanceRate: applications ? (100 * applications.accepted) / applications.total : null,
          participants: participation?.participants ?? 0,
          attendanceRate: participation?.rate ?? null,
          teams: contest?.teams ?? 0,
          published: contest?.published ?? 0,
          trainingCostKurus: earnings.get(event.id)?.totalKurus ?? 0,
        };
      });
      return { items, total: totals[0]!.total, page, pageSize };
    }, snapshot);
  }

  async export(actor: Actor, context: EventContext, query: EventReportQuery, format: 'csv' | 'pdf') {
    const report = await this.eventReport(context, query);
    const file =
      format === 'csv' ? Readable.from([Buffer.from(reportCsv(report), 'utf8')]) : reportPdf(report);
    await this.db.transaction((db) =>
      this.audit.record(db, actor, {
        action: 'report.exported',
        entityType: 'event',
        entityId: context.id,
        eventId: context.id,
        details: { format, category: query.category ?? null, facultyId: query.facultyId ?? null },
      }),
    );
    return file;
  }

  private async juryReport(db: DbOrTx, eventId: string): Promise<EventReport['jury']> {
    const [counts] = await db
      .select({
        expected: count(),
        completed: countWhere(eq(juryEvaluations.status, 'submitted')),
      })
      .from(juryEvaluations)
      .innerJoin(
        criteriaSets,
        and(
          eq(criteriaSets.id, juryEvaluations.criteriaSetId),
          eq(criteriaSets.kind, JURY_KIND),
          eq(criteriaSets.status, 'active'),
        ),
      )
      .innerJoin(
        gameVersions,
        and(
          eq(gameVersions.id, juryEvaluations.gameVersionId),
          eq(gameVersions.isFinal, true),
          eq(gameVersions.status, 'ready'),
        ),
      )
      .where(eq(juryEvaluations.eventId, eventId));
    const clock = await readResultsClock(db, eventId);
    const [result] = await db
      .select({ awards: count() })
      .from(awards)
      .where(and(eq(awards.eventId, eventId), sql`${clock.announced}::boolean`));
    return { ...counts!, results: clock.announced ? result! : null };
  }
}
