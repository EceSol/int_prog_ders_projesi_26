import type { ApplicationStatus, AssignmentQuery, ManualAssignInput, RecuseInput } from '@gamejam/shared';
import { canTransition } from '@gamejam/shared';
import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, inArray, ne, sql } from 'drizzle-orm';
import type { Actor, EventContext } from '../../common/access/access.js';
import { AuditService } from '../../common/audit/audit.service.js';
import { conflict, invalidState, notFound } from '../../common/errors/app-error.js';
import { DB, type Db, type Tx } from '../../db/client.js';
import {
  applications,
  applicationStatusHistory,
  criteria,
  departments,
  eventRoles,
  evaluationScores,
  evaluatorAssignments,
  faculties,
  users,
} from '../../db/schema/index.js';
import { GithubProfilesService } from './github-profiles.service.js';
import { loadProgress } from './selection.queries.js';
import {
  type ActiveSet,
  assertApplicationStageEnded,
  findActiveSet,
  isApplicationStageEnded,
  lockEvent,
  readSettings,
  requireActiveSet,
} from './selection.helpers.js';

interface SlotApplication {
  id: string;
  number: number;
  status: ApplicationStatus;
}

@Injectable()
export class AssignmentsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly audit: AuditService,
    private readonly github: GithubProfilesService,
  ) {}

  /**
   * Başvuru dönemi bittikten sonra, değerlendirmeye alınabilir her başvuruya gereken sayıda organizatör atar.
   * Yük dengeli: her seferinde en az bekleyen işi olan organizatör seçilir. İşlem etkinlik kilidi altında
   * yapılır; aynı anda gelen iki istek sırayla çalışır, ikincisi birincinin atamalarını görür ve fazla atama yapmaz.
   */
  async autoAssign(actor: Actor, event: EventContext) {
    return this.db.transaction(async (tx) => {
      await assertApplicationStageEnded(tx, event.id, 'share');
      await lockEvent(tx, event.id);
      const set = await requireActiveSet(tx, event.id, 'share');
      const settings = await readSettings(tx, event.id);
      // Başvuru satırları kilitlenir: aynı anda geri çekilen başvuruya atama yapılmaz.
      const candidates = await tx
        .select({ id: applications.id, number: applications.number, status: applications.status })
        .from(applications)
        .where(
          and(eq(applications.eventId, event.id), inArray(applications.status, ['verified', 'in_review'])),
        )
        .orderBy(asc(applications.number))
        .for('no key update');
      const result = await this.fillSlots(
        tx,
        actor,
        event.id,
        set,
        settings.evaluatorsPerApplication,
        candidates,
      );
      await this.audit.record(tx, actor, {
        action: 'assignment.auto_created',
        entityType: 'event',
        entityId: event.id,
        eventId: event.id,
        details: { assigned: result.created, applications: result.touched, unfilled: result.unfilled },
      });
      return { assigned: result.created, applications: result.touched, unfilled: result.unfilled };
    });
  }

  async assignManual(actor: Actor, event: EventContext, input: ManualAssignInput) {
    return this.db.transaction(async (tx) => {
      await assertApplicationStageEnded(tx, event.id, 'share');
      await lockEvent(tx, event.id);
      const set = await requireActiveSet(tx, event.id, 'share');
      const settings = await readSettings(tx, event.id);

      const [application] = await tx
        .select({ id: applications.id, number: applications.number, status: applications.status })
        .from(applications)
        .where(and(eq(applications.id, input.applicationId), eq(applications.eventId, event.id)))
        .for('no key update');
      if (!application) throw notFound('Başvuru');
      if (application.status !== 'verified' && application.status !== 'in_review') {
        throw invalidState('Yalnızca doğrulanmış ya da değerlendirmedeki başvuruya değerlendirici atanır.');
      }
      const [evaluator] = await tx
        .select({ id: users.id })
        .from(eventRoles)
        .innerJoin(users, eq(users.id, eventRoles.userId))
        .where(
          and(
            eq(eventRoles.eventId, event.id),
            eq(eventRoles.userId, input.evaluatorId),
            eq(eventRoles.role, 'organizer'),
            eq(users.status, 'active'),
          ),
        );
      if (!evaluator) throw notFound('Değerlendirici');

      const rows = await tx
        .select({
          evaluatorId: evaluatorAssignments.evaluatorId,
          status: evaluatorAssignments.status,
          criteriaSetId: evaluatorAssignments.criteriaSetId,
        })
        .from(evaluatorAssignments)
        .where(
          and(
            eq(evaluatorAssignments.eventId, event.id),
            eq(evaluatorAssignments.applicationId, application.id),
          ),
        );
      const theirs = rows.filter((row) => row.evaluatorId === evaluator.id);
      if (theirs.some((row) => row.status === 'recused')) {
        throw invalidState('Bu kişi bu başvurudan çekildi; yeniden atanamaz.');
      }
      if (theirs.some((row) => row.criteriaSetId === set.id))
        throw conflict('Bu kişi bu başvuruya zaten atanmış.');
      const filled = rows.filter((row) => row.criteriaSetId === set.id && row.status !== 'recused').length;
      if (filled >= settings.evaluatorsPerApplication) {
        throw invalidState('Bu başvuru için gerekli sayıda değerlendirici zaten atanmış.');
      }

      const [created] = await tx
        .insert(evaluatorAssignments)
        .values({
          eventId: event.id,
          applicationId: application.id,
          evaluatorId: evaluator.id,
          criteriaSetId: set.id,
        })
        .returning({ id: evaluatorAssignments.id });
      if (!created) throw new Error('Atama kaydı dönmedi');
      await this.startReview(tx, actor, event.id, application);
      await this.audit.record(tx, actor, {
        action: 'assignment.created',
        entityType: 'application',
        entityId: application.id,
        eventId: event.id,
        details: { evaluatorId: evaluator.id, manual: true },
      });
      return created;
    });
  }

  /** Giriş yapan organizatörün güncel ölçüt sürümündeki atamaları. */
  async listMine(actor: Actor, event: EventContext, query: AssignmentQuery) {
    const active = await findActiveSet(this.db, event.id);
    if (!active) return { criteriaSet: null, items: [] };
    const rows = await this.db
      .select({
        id: evaluatorAssignments.id,
        status: evaluatorAssignments.status,
        submittedAt: evaluatorAssignments.submittedAt,
        createdAt: evaluatorAssignments.createdAt,
        applicationNumber: applications.number,
        applicantName: applications.fullName,
        category: applications.category,
        classYear: applications.classYear,
        applicationStatus: applications.status,
        // Aynı kişi aynı başvuruyu önceki ölçüt sürümüyle puanlamışsa "yeniden puanlanmalı".
        rescore: sql<boolean>`exists (
          select 1 from evaluator_assignments old
          where old.application_id = ${evaluatorAssignments.applicationId}
            and old.evaluator_id = ${evaluatorAssignments.evaluatorId}
            and old.criteria_set_id <> ${evaluatorAssignments.criteriaSetId}
            and old.status = 'submitted')`,
      })
      .from(evaluatorAssignments)
      .innerJoin(applications, eq(applications.id, evaluatorAssignments.applicationId))
      .where(
        and(
          eq(evaluatorAssignments.eventId, event.id),
          eq(evaluatorAssignments.evaluatorId, actor.userId),
          eq(evaluatorAssignments.criteriaSetId, active.id),
          query.status ? eq(evaluatorAssignments.status, query.status) : undefined,
        ),
      )
      .orderBy(asc(evaluatorAssignments.status), asc(applications.number));
    return { criteriaSet: active, items: rows };
  }

  /**
   * Tek atamanın ekranı. Yalnızca kendi atamanı görürsün; başkasınınki ya da başka etkinliğinki "bulunamadı" döner.
   * Transkript bağlantısı yok (dosya modülü sonra eklenecek); iletişim bilgisi (e-posta, telefon, öğrenci no) de verilmez.
   */
  async getMine(actor: Actor, event: EventContext, assignmentId: string) {
    const [assignment] = await this.db
      .select()
      .from(evaluatorAssignments)
      .where(
        and(
          eq(evaluatorAssignments.id, assignmentId),
          eq(evaluatorAssignments.eventId, event.id),
          eq(evaluatorAssignments.evaluatorId, actor.userId),
        ),
      );
    if (!assignment) throw notFound('Atama');

    const [application] = await this.db
      .select({
        id: applications.id,
        number: applications.number,
        status: applications.status,
        fullName: applications.fullName,
        category: applications.category,
        classYear: applications.classYear,
        gpa: applications.gpa,
        faculty: faculties.name,
        department: departments.name,
        experience: applications.experience,
        technologies: applications.technologies,
        motivation: applications.motivation,
        githubUsername: applications.githubUsername,
        portfolioUrl: applications.portfolioUrl,
      })
      .from(applications)
      .leftJoin(faculties, eq(faculties.id, applications.facultyId))
      .leftJoin(departments, eq(departments.id, applications.departmentId))
      .where(and(eq(applications.id, assignment.applicationId), eq(applications.eventId, event.id)));
    if (!application) throw notFound('Başvuru');

    const [criteriaRows, scoreRows, active] = await Promise.all([
      this.db
        .select({
          id: criteria.id,
          name: criteria.name,
          description: criteria.description,
          minScore: criteria.minScore,
          maxScore: criteria.maxScore,
          weight: criteria.weight,
        })
        .from(criteria)
        .where(and(eq(criteria.eventId, event.id), eq(criteria.setId, assignment.criteriaSetId)))
        .orderBy(asc(criteria.position), asc(criteria.name)),
      this.db
        .select({ criterionId: evaluationScores.criterionId, score: evaluationScores.score })
        .from(evaluationScores)
        .where(eq(evaluationScores.assignmentId, assignment.id)),
      findActiveSet(this.db, event.id),
    ]);
    const { githubUsername, portfolioUrl, ...summary } = application;
    // GitHub sorgusu veritabanı işlemlerinin dışında yapılır; hata verse de ekran açılır (kabul testi 21).
    const github = await this.github.getCard(githubUsername);
    return {
      id: assignment.id,
      status: assignment.status,
      privateNote: assignment.privateNote,
      recusedReason: assignment.recusedReason,
      submittedAt: assignment.submittedAt,
      /** false: ölçüt sürümü değişti, bu atama artık puanlanamaz. */
      current: active?.id === assignment.criteriaSetId,
      criteria: criteriaRows,
      scores: Object.fromEntries(scoreRows.map((row) => [row.criterionId, row.score])),
      application: {
        ...summary,
        // Bağlantı yalnızca https ise gösterilir; sunucu bu adrese hiç istek atmaz.
        portfolioUrl: portfolioUrl && /^https:\/\//i.test(portfolioUrl) ? portfolioUrl : null,
      },
      github,
    };
  }

  /** "Bu kişiyi tanıyorum": gerekçeyle atamadan çekilir; mümkünse yerine başka bir organizatör atanır. */
  async recuse(actor: Actor, event: EventContext, assignmentId: string, input: RecuseInput) {
    return this.db.transaction(async (tx) => {
      const [assignment] = await tx
        .select()
        .from(evaluatorAssignments)
        .where(
          and(
            eq(evaluatorAssignments.id, assignmentId),
            eq(evaluatorAssignments.eventId, event.id),
            eq(evaluatorAssignments.evaluatorId, actor.userId),
          ),
        )
        .for('update');
      if (!assignment) throw notFound('Atama');
      if (assignment.status !== 'pending') {
        throw invalidState('Gönderilmiş puan geri alınamaz; çekilmiş atamadan yeniden çekilemezsin.');
      }
      await tx.delete(evaluationScores).where(eq(evaluationScores.assignmentId, assignment.id));
      await tx
        .update(evaluatorAssignments)
        .set({ status: 'recused', recusedReason: input.reason, privateNote: '' })
        .where(eq(evaluatorAssignments.id, assignment.id));
      await this.audit.record(tx, actor, {
        action: 'assignment.recused',
        entityType: 'application',
        entityId: assignment.applicationId,
        eventId: event.id,
        reason: input.reason,
      });

      // Yerine biri atanır: yalnızca aşama bitmişse ve bu atama hâlâ güncel ölçüt sürümündeyse.
      if ((await isApplicationStageEnded(tx, event.id, 'share')) !== true) return { replaced: false };
      await lockEvent(tx, event.id);
      const active = await findActiveSet(tx, event.id, 'share');
      if (!active || active.id !== assignment.criteriaSetId) return { replaced: false };
      const settings = await readSettings(tx, event.id);
      const [application] = await tx
        .select({ id: applications.id, number: applications.number, status: applications.status })
        .from(applications)
        .where(and(eq(applications.id, assignment.applicationId), eq(applications.eventId, event.id)))
        .for('no key update');
      if (!application || !['verified', 'in_review'].includes(application.status)) return { replaced: false };
      const filled = await this.fillSlots(tx, actor, event.id, active, settings.evaluatorsPerApplication, [
        application,
      ]);
      return { replaced: filled.created > 0 };
    });
  }

  /** Genel bakış: kimin ne kadar işi var, hangi başvuru atama ya da puan bekliyor. */
  async overview(event: EventContext) {
    const [settings, active, stageEnded] = await Promise.all([
      readSettings(this.db, event.id),
      findActiveSet(this.db, event.id),
      isApplicationStageEnded(this.db, event.id),
    ]);
    const required = settings.evaluatorsPerApplication;
    const progress = await loadProgress(this.db, event.id, active?.id ?? null);
    const evaluators = await this.db.execute<{
      id: string;
      name: string;
      pending: number;
      submitted: number;
      recused: number;
    }>(sql`
      select u.id, u.name,
        (count(ea.id) filter (where ea.status = 'pending'))::int as pending,
        (count(ea.id) filter (where ea.status = 'submitted'))::int as submitted,
        (count(ea.id) filter (where ea.status = 'recused'))::int as recused
      from event_roles er
      join users u on u.id = er.user_id
      left join evaluator_assignments ea
        on ea.evaluator_id = u.id and ea.event_id = er.event_id and ea.criteria_set_id = ${active?.id ?? null}
      where er.event_id = ${event.id} and er.role = 'organizer' and u.status = 'active'
      group by u.id
      order by u.name, u.id
    `);

    const awaiting = progress.filter((row) => row.assigned < required);
    return {
      stageEnded,
      criteriaSet: active ?? null,
      evaluatorsPerApplication: required,
      counts: {
        candidates: progress.length,
        awaitingAssignment: awaiting.length,
        evaluating: progress.filter((row) => row.assigned >= required && row.submitted < required).length,
        complete: progress.filter((row) => row.submitted >= required).length,
      },
      evaluators: evaluators.rows,
      awaiting: awaiting.slice(0, 100).map((row) => ({
        applicationId: row.applicationId,
        number: row.number,
        fullName: row.fullName,
        category: row.category,
        assigned: row.assigned,
      })),
    };
  }

  /**
   * Verilen başvurulara eksik değerlendirici slotlarını doldurur. Çağıran etkinlik kilidini almış olmalıdır.
   * Bir başvuruya o başvurudan çekilmiş ya da bu sürümde zaten atanmış kişi atanmaz.
   */
  private async fillSlots(
    tx: Tx,
    actor: Actor,
    eventId: string,
    set: ActiveSet,
    required: number,
    targets: readonly SlotApplication[],
  ) {
    const empty = { created: 0, touched: 0, unfilled: 0 };
    if (targets.length === 0) return empty;

    const evaluators = await tx
      .select({ id: users.id })
      .from(eventRoles)
      .innerJoin(users, eq(users.id, eventRoles.userId))
      .where(
        and(eq(eventRoles.eventId, eventId), eq(eventRoles.role, 'organizer'), eq(users.status, 'active')),
      )
      .orderBy(asc(users.id));
    const existing = await tx
      .select({
        applicationId: evaluatorAssignments.applicationId,
        evaluatorId: evaluatorAssignments.evaluatorId,
        status: evaluatorAssignments.status,
        criteriaSetId: evaluatorAssignments.criteriaSetId,
      })
      .from(evaluatorAssignments)
      .where(
        and(
          eq(evaluatorAssignments.eventId, eventId),
          inArray(
            evaluatorAssignments.applicationId,
            targets.map((target) => target.id),
          ),
        ),
      );
    const pendingRows = await tx
      .select({ evaluatorId: evaluatorAssignments.evaluatorId, total: sql<number>`count(*)::int` })
      .from(evaluatorAssignments)
      .where(
        and(
          eq(evaluatorAssignments.eventId, eventId),
          eq(evaluatorAssignments.criteriaSetId, set.id),
          eq(evaluatorAssignments.status, 'pending'),
        ),
      )
      .groupBy(evaluatorAssignments.evaluatorId);
    const load = new Map(pendingRows.map((row) => [row.evaluatorId, row.total]));

    const created: { applicationId: string; evaluatorId: string }[] = [];
    let unfilled = 0;
    for (const target of [...targets].sort((a, b) => a.number - b.number)) {
      const rows = existing.filter((row) => row.applicationId === target.id);
      const filled = rows.filter((row) => row.criteriaSetId === set.id && row.status !== 'recused').length;
      const taken = new Set(
        rows
          .filter((row) => row.status === 'recused' || row.criteriaSetId === set.id)
          .map((row) => row.evaluatorId),
      );
      const free = evaluators
        .filter((evaluator) => !taken.has(evaluator.id))
        .sort((a, b) => (load.get(a.id) ?? 0) - (load.get(b.id) ?? 0) || a.id.localeCompare(b.id));
      const missing = Math.max(0, required - filled);
      const chosen = free.slice(0, missing);
      for (const evaluator of chosen) {
        created.push({ applicationId: target.id, evaluatorId: evaluator.id });
        load.set(evaluator.id, (load.get(evaluator.id) ?? 0) + 1);
      }
      if (chosen.length < missing) unfilled += 1;
    }
    if (created.length === 0) return { ...empty, unfilled };

    await tx
      .insert(evaluatorAssignments)
      .values(created.map((row) => ({ eventId, criteriaSetId: set.id, ...row })));
    const touched = new Set(created.map((row) => row.applicationId));
    for (const target of targets) {
      if (touched.has(target.id)) await this.startReview(tx, actor, eventId, target);
    }
    return { created: created.length, touched: touched.size, unfilled };
  }

  /** Atanan 'verified' başvuru 'in_review' olur; geçiş kaydı aynı işlemde yazılır. */
  private async startReview(tx: Tx, actor: Actor, eventId: string, application: SlotApplication) {
    if (application.status === 'in_review' || !canTransition(application.status, 'in_review')) return;
    const changed = await tx
      .update(applications)
      .set({ status: 'in_review' })
      .where(
        and(
          eq(applications.id, application.id),
          eq(applications.status, application.status),
          ne(applications.status, 'in_review'),
        ),
      )
      .returning({ id: applications.id });
    if (changed.length === 0) return;
    await tx.insert(applicationStatusHistory).values({
      eventId,
      applicationId: application.id,
      fromStatus: application.status,
      toStatus: 'in_review',
      actorId: actor.userId,
      reason: 'Değerlendirici atandı',
    });
  }
}
