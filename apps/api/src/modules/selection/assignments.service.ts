import type { ApplicationStatus, AssignmentQuery, ManualAssignInput, RecuseInput } from '@gamejam/shared';
import { canTransition } from '@gamejam/shared';
import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, inArray, ne, type SQL, sql } from 'drizzle-orm';
import type { Actor, EventContext } from '../../common/access/access.js';
import { AuditService } from '../../common/audit/audit.service.js';
import { conflict, invalidState, notFound } from '../../common/errors/app-error.js';
import { DB, type Db, type Tx } from '../../db/client.js';
import {
  applications,
  applicationStatusHistory,
  criteria,
  departments,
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
  eligibleEvaluatorIds,
  findActiveSet,
  holdsSlot,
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

/** Emekliye ayrılan atamada, o kişiye gösterilen gerekçe. */
const RETIRED_REASON = 'Erişimin kalktığı için yerine başka bir değerlendirici atandı.';

interface AssignmentRow {
  id: string;
  applicationId: string;
  evaluatorId: string;
  status: 'pending' | 'submitted' | 'recused';
  criteriaSetId: string;
  createdAt: Date;
}

/** Bu sürümde erişimi kalkmış kişilerin bekleyen atamaları; en eskiden yeniye. */
function staleOf(rows: readonly AssignmentRow[], setId: string, eligible: ReadonlySet<string>) {
  return rows
    .filter(
      (row) => row.criteriaSetId === setId && row.status === 'pending' && !eligible.has(row.evaluatorId),
    )
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id));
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
      const eligible = new Set(await eligibleEvaluatorIds(tx, event.id));
      if (!eligible.has(input.evaluatorId)) throw notFound('Değerlendirici');
      const evaluator = { id: input.evaluatorId };

      const rows = await tx
        .select({
          id: evaluatorAssignments.id,
          applicationId: evaluatorAssignments.applicationId,
          evaluatorId: evaluatorAssignments.evaluatorId,
          status: evaluatorAssignments.status,
          criteriaSetId: evaluatorAssignments.criteriaSetId,
          createdAt: evaluatorAssignments.createdAt,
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
      // Erişimi kalkmış kişinin bekleyen ataması yer tutmaz; gönderilmiş puanlar tutar.
      const filled = rows.filter((row) => row.criteriaSetId === set.id && holdsSlot(row, eligible)).length;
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
      // Doldurulan yerin eski sahibi (erişimi kalkmış, bekleyen atama) emekliye ayrılır.
      await this.retireReplaced(tx, actor, event.id, staleOf(rows, set.id, eligible).slice(0, 1));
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

  /**
   * "Bu kişiyi tanıyorum": gerekçeyle atamadan çekilir; mümkünse yerine başka bir organizatör atanır.
   * Kilit sırası diğer yönetim işlemleriyle aynıdır: önce etkinlik, sonra atama ve başvuru. Etkinleştirme de
   * etkinlik kilidiyle çalıştığı için çekilme, ölçüt sürümü değişirken yarım kalıp eski atamaya uygulanmaz.
   * (Aktif küme kilitsiz okunur: etkinlik kilidi tutulduğu sürece değişemez; puan gönderme ise önce atamayı,
   * sonra kümeyi kilitler, burada küme kilitlenseydi iki işlem birbirini bekleyebilirdi.)
   */
  async recuse(actor: Actor, event: EventContext, assignmentId: string, input: RecuseInput) {
    return this.db.transaction(async (tx) => {
      await lockEvent(tx, event.id);
      const active = await findActiveSet(tx, event.id);
      const findOwn = async (condition: SQL | undefined) => {
        const [row] = await tx
          .select()
          .from(evaluatorAssignments)
          .where(
            and(
              eq(evaluatorAssignments.eventId, event.id),
              eq(evaluatorAssignments.evaluatorId, actor.userId),
              condition,
            ),
          )
          .for('no key update');
        return row;
      };
      const requested = await findOwn(eq(evaluatorAssignments.id, assignmentId));
      if (!requested) throw notFound('Atama');
      if (requested.status !== 'pending') {
        throw invalidState('Gönderilmiş puan geri alınamaz; çekilmiş atamadan yeniden çekilemezsin.');
      }

      // İstek eski ölçüt sürümündeki bir atamaya gelmiş olabilir (sayfa açıkken sürüm değişti).
      // Çekilme niyeti aynı başvuru içindir: aynı kişinin güncel sürümdeki atamasına uygulanır.
      let assignment = requested;
      if (requested.criteriaSetId !== active?.id) {
        const current = active
          ? await findOwn(
              and(
                eq(evaluatorAssignments.applicationId, requested.applicationId),
                eq(evaluatorAssignments.criteriaSetId, active.id),
              ),
            )
          : undefined;
        if (!current) {
          throw invalidState('Ölçütler güncellendi; bu atama artık geçerli değil. Puanlama listeni yenile.');
        }
        if (current.status !== 'pending') {
          throw invalidState('Gönderilmiş puan geri alınamaz; çekilmiş atamadan yeniden çekilemezsin.');
        }
        assignment = current;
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

      // Yerine biri atanır: yalnızca aşama bitmişse. Bu noktada atama güncel ölçüt sürümündedir.
      // `needsReviewer`: yer gerçekten boş kaldı (başvuru hâlâ değerlendirilebiliyor ve uygun kimse yok);
      // ekran yalnızca o zaman "elle atama yap" der.
      if (!active || (await isApplicationStageEnded(tx, event.id, 'share')) !== true) {
        return { replaced: false, needsReviewer: false };
      }
      const settings = await readSettings(tx, event.id);
      const [application] = await tx
        .select({ id: applications.id, number: applications.number, status: applications.status })
        .from(applications)
        .where(and(eq(applications.id, assignment.applicationId), eq(applications.eventId, event.id)))
        .for('no key update');
      if (!application || !['verified', 'in_review'].includes(application.status)) {
        return { replaced: false, needsReviewer: false };
      }
      const filled = await this.fillSlots(tx, actor, event.id, active, settings.evaluatorsPerApplication, [
        application,
      ]);
      return { replaced: filled.created > 0, needsReviewer: filled.unfilled > 0 };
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
    // Yeterince değerlendirici atanmış ama puanları tamamlanmamış başvurular: kimin puanı eksik görünsün.
    const scoring = progress.filter((row) => row.assigned >= required && row.submitted < required);
    const shownScoring = scoring.slice(0, 100);
    const waiting = new Map<string, string[]>();
    if (active && shownScoring.length > 0) {
      const pendingRows = await this.db
        .select({ applicationId: evaluatorAssignments.applicationId, name: users.name })
        .from(evaluatorAssignments)
        .innerJoin(users, eq(users.id, evaluatorAssignments.evaluatorId))
        .where(
          and(
            eq(evaluatorAssignments.eventId, event.id),
            eq(evaluatorAssignments.criteriaSetId, active.id),
            eq(evaluatorAssignments.status, 'pending'),
            inArray(
              evaluatorAssignments.applicationId,
              shownScoring.map((row) => row.applicationId),
            ),
            // Erişimi kalkmış kişinin bekleyen ataması yer tutmuyor (loadProgress ile aynı kural).
            sql`exists (select 1 from event_roles er where er.event_id = ${evaluatorAssignments.eventId}
              and er.user_id = ${evaluatorAssignments.evaluatorId} and er.role = 'organizer')`,
            eq(users.status, 'active'),
          ),
        )
        .orderBy(asc(users.name), asc(users.id));
      for (const row of pendingRows) {
        waiting.set(row.applicationId, [...(waiting.get(row.applicationId) ?? []), row.name]);
      }
    }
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
      scoring: shownScoring.map((row) => ({
        applicationId: row.applicationId,
        number: row.number,
        fullName: row.fullName,
        category: row.category,
        assigned: row.assigned,
        submitted: row.submitted,
        waitingOn: waiting.get(row.applicationId) ?? [],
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

    const evaluatorIds = await eligibleEvaluatorIds(tx, eventId);
    const eligible = new Set(evaluatorIds);
    const existing = await tx
      .select({
        id: evaluatorAssignments.id,
        applicationId: evaluatorAssignments.applicationId,
        evaluatorId: evaluatorAssignments.evaluatorId,
        status: evaluatorAssignments.status,
        criteriaSetId: evaluatorAssignments.criteriaSetId,
        createdAt: evaluatorAssignments.createdAt,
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
    const replaced: AssignmentRow[] = [];
    let unfilled = 0;
    for (const target of [...targets].sort((a, b) => a.number - b.number)) {
      const rows = existing.filter((row) => row.applicationId === target.id);
      // Erişimi kalkmış kişinin bekleyen ataması yer tutmaz; gönderilmiş puanlar tutar.
      const filled = rows.filter((row) => row.criteriaSetId === set.id && holdsSlot(row, eligible)).length;
      const taken = new Set(
        rows
          .filter((row) => row.status === 'recused' || row.criteriaSetId === set.id)
          .map((row) => row.evaluatorId),
      );
      const free = evaluatorIds
        .filter((id) => !taken.has(id))
        .sort((a, b) => (load.get(a) ?? 0) - (load.get(b) ?? 0) || a.localeCompare(b));
      const missing = Math.max(0, required - filled);
      const chosen = free.slice(0, missing);
      for (const evaluatorId of chosen) {
        created.push({ applicationId: target.id, evaluatorId });
        load.set(evaluatorId, (load.get(evaluatorId) ?? 0) + 1);
      }
      // Yeni atanan kadar, erişimi kalkmış kişilerin bekleyen atamaları emekliye ayrılır (en eskiden başlayarak).
      replaced.push(...staleOf(rows, set.id, eligible).slice(0, chosen.length));
      if (chosen.length < missing) unfilled += 1;
    }
    if (created.length === 0) return { ...empty, unfilled };

    await tx
      .insert(evaluatorAssignments)
      .values(created.map((row) => ({ eventId, criteriaSetId: set.id, ...row })));
    await this.retireReplaced(tx, actor, eventId, replaced);
    const touched = new Set(created.map((row) => row.applicationId));
    for (const target of targets) {
      if (touched.has(target.id)) await this.startReview(tx, actor, eventId, target);
    }
    return { created: created.length, touched: touched.size, unfilled };
  }

  /**
   * Yerine başkası atanan, erişimi kalkmış kişinin bekleyen ataması emekliye ayrılır ('recused'). Böylece rolü
   * geri verilse bile aynı başvuruya ikinci bir puan giremez. Gönderilmiş puanlara dokunulmaz (yalnızca 'pending'
   * satırlar işlenir). Atama satırı önce kilitlenir: aynı anda taslak kaydeden kişinin puanı geride kalmaz.
   */
  private async retireReplaced(
    tx: Tx,
    actor: Actor,
    eventId: string,
    replaced: readonly { id: string; evaluatorId: string; applicationId: string }[],
  ) {
    if (replaced.length === 0) return;
    const locked = await tx
      .select({ id: evaluatorAssignments.id })
      .from(evaluatorAssignments)
      .where(
        and(
          eq(evaluatorAssignments.eventId, eventId),
          inArray(
            evaluatorAssignments.id,
            replaced.map((row) => row.id),
          ),
          eq(evaluatorAssignments.status, 'pending'),
        ),
      )
      .for('no key update');
    const ids = new Set(locked.map((row) => row.id));
    if (ids.size === 0) return;
    await tx.delete(evaluationScores).where(inArray(evaluationScores.assignmentId, [...ids]));
    await tx
      .update(evaluatorAssignments)
      .set({ status: 'recused', recusedReason: RETIRED_REASON, privateNote: '' })
      .where(inArray(evaluatorAssignments.id, [...ids]));
    for (const row of replaced.filter((item) => ids.has(item.id))) {
      await this.audit.record(tx, actor, {
        action: 'assignment.retired',
        entityType: 'application',
        entityId: row.applicationId,
        eventId,
        details: { evaluatorId: row.evaluatorId },
      });
    }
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
