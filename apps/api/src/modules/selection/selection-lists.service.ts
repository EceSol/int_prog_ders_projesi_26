import {
  type ApplicationStatus,
  CATEGORY_LABELS,
  type CreateSelectionListInput,
  type FinalizeListInput,
  type MoveEntryInput,
  OUTCOME_LABELS,
  canTransition,
} from '@gamejam/shared';
import { createHash } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import type { Actor, EventContext } from '../../common/access/access.js';
import { AuditService } from '../../common/audit/audit.service.js';
import { toCsv } from '../../common/csv.js';
import { AppError, conflict, invalidState, notFound } from '../../common/errors/app-error.js';
import { DB, type Db, type DbOrTx, type Tx } from '../../db/client.js';
import {
  applications,
  applicationStatusHistory,
  categoryQuotas,
  criteria,
  criteriaSets,
  evaluationScores,
  evaluatorAssignments,
  selectionEntries,
  selectionLists,
  users,
} from '../../db/schema/index.js';
import { findPreviousRejections } from './previous-rejection.js';
import { type RankedEntry, type RankingCandidate, type RankingQuota, rankCandidates } from './ranking.js';
import { type CandidateProgress, loadProgress } from './selection.queries.js';
import { findActiveSet, lockEvent, readSettings, requireActiveSet } from './selection.helpers.js';

const OUTCOME_ORDER = { selected: 0, waitlisted: 1, rejected: 2 } as const;
/** Değerlendirmesi beklenen başvurular: atanmış (değerlendirmede) ve henüz kimseye atanmamış (doğrulanmış) olanlar. */
const AWAITING_SCORES: readonly ApplicationStatus[] = ['verified', 'in_review'];
/** Yalnızca bu durumlardaki başvuruların durumu liste kesinleşince kendiliğinden değişir. */
const FOLLOWS_LIST: readonly ApplicationStatus[] = ['in_review', 'selected', 'waitlisted'];

interface Plan {
  setId: string;
  entries: (RankedEntry & { isManual?: boolean; manualReason?: string | null })[];
  missing: (CandidateProgress & { required: number })[];
}

/**
 * Taslağın "içerik sürümü": kayıtların sonucu ve elle değişiklik izi. Kullanıcı ekranda bir taslağı görüp onay
 * verdikten sonra o taslak değiştiyse (başkası bir kaydı taşıdıysa) sürüm de değişir.
 */
function entriesRevision(
  rows: readonly { id: string; outcome: string; isManual: boolean; manualReason: string | null }[],
): string {
  const ordered = [...rows].sort((a, b) => a.id.localeCompare(b.id));
  return createHash('sha256')
    .update(JSON.stringify(ordered.map((row) => [row.id, row.outcome, row.isManual, row.manualReason])))
    .digest('hex')
    .slice(0, 32);
}

export interface SkippedChange {
  applicationId: string;
  applicationNumber: number;
  from: ApplicationStatus;
  to: ApplicationStatus;
  reason: string;
}

@Injectable()
export class SelectionListsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly audit: AuditService,
  ) {}

  /**
   * Yeni taslak liste. Kesinleşmiş liste yoksa puanlardan hesaplanır; varsa bu bir düzeltme sürümüdür:
   * kesinleşmiş listenin kopyası açılır, gerekçe zorunludur. Eski taslaklar 'superseded' olur.
   */
  async create(actor: Actor, event: EventContext, input: CreateSelectionListInput) {
    return this.db.transaction(async (tx) => {
      await lockEvent(tx, event.id);
      // Onaylanan taslak hâlâ yerinde mi? Aynı etkinlik kilidi altında bakılır; yeni taslak açan ya da taslağı
      // elle değiştiren başka bir organizatör araya girdiyse onun çalışması sessizce silinmez.
      if (input.expectedDraft !== undefined) {
        const [openDraft] = await tx
          .select({ id: selectionLists.id })
          .from(selectionLists)
          .where(and(eq(selectionLists.eventId, event.id), eq(selectionLists.status, 'draft')))
          .orderBy(desc(selectionLists.version))
          .limit(1);
        const seen = input.expectedDraft;
        const unchanged =
          seen === null
            ? !openDraft
            : openDraft?.id === seen.id &&
              (await this.draftRevision(tx, event.id, openDraft.id)) === seen.revision;
        if (!unchanged) {
          throw conflict(
            'Taslak sen bakarken değişti. Sayfayı yenileyip güncel taslağı gözden geçir, sonra yeniden dene.',
          );
        }
      }
      const [final] = await tx
        .select()
        .from(selectionLists)
        .where(and(eq(selectionLists.eventId, event.id), eq(selectionLists.status, 'final')))
        .for('update');
      if (final && !input.reason) {
        const message = 'Kesinleşmiş listeyi düzeltmek için gerekçe yaz.';
        throw new AppError('VALIDATION_FAILED', message, { reason: [message] });
      }

      const plan: Plan = final
        ? {
            setId: final.criteriaSetId,
            entries: (
              await tx.select().from(selectionEntries).where(eq(selectionEntries.listId, final.id))
            ).map(({ applicationId, category, outcome, rank, score, breakdown, isManual, manualReason }) => ({
              applicationId,
              category,
              outcome,
              rank,
              score,
              breakdown,
              isManual,
              manualReason,
            })),
            missing: [],
          }
        : await this.compute(tx, event.id);
      const [last] = await tx
        .select({ version: selectionLists.version })
        .from(selectionLists)
        .where(eq(selectionLists.eventId, event.id))
        .orderBy(desc(selectionLists.version))
        .limit(1);
      await tx
        .update(selectionLists)
        .set({ status: 'superseded' })
        .where(and(eq(selectionLists.eventId, event.id), eq(selectionLists.status, 'draft')));

      const [list] = await tx
        .insert(selectionLists)
        .values({
          eventId: event.id,
          version: (last?.version ?? 0) + 1,
          criteriaSetId: plan.setId,
          reason: input.reason ?? null,
          createdBy: actor.userId,
        })
        .returning({ id: selectionLists.id, version: selectionLists.version });
      if (!list) throw new Error('Liste kaydı dönmedi');
      await tx
        .insert(selectionEntries)
        .values(plan.entries.map((entry) => ({ ...entry, eventId: event.id, listId: list.id })));
      await this.audit.record(tx, actor, {
        action: final ? 'selection_list.revision_created' : 'selection_list.created',
        entityType: 'selection_list',
        entityId: list.id,
        eventId: event.id,
        reason: input.reason,
        details: { version: list.version, entries: plan.entries.length, missing: plan.missing.length },
      });
      return { ...list, entryCount: plan.entries.length, correction: Boolean(final), missing: plan.missing };
    });
  }

  private async draftRevision(db: DbOrTx, eventId: string, listId: string) {
    const rows = await db
      .select({
        id: selectionEntries.id,
        outcome: selectionEntries.outcome,
        isManual: selectionEntries.isManual,
        manualReason: selectionEntries.manualReason,
      })
      .from(selectionEntries)
      .where(and(eq(selectionEntries.eventId, eventId), eq(selectionEntries.listId, listId)));
    return entriesRevision(rows);
  }

  async list(event: EventContext) {
    const lists = await this.db
      .select({
        id: selectionLists.id,
        version: selectionLists.version,
        status: selectionLists.status,
        reason: selectionLists.reason,
        createdAt: selectionLists.createdAt,
        finalizedAt: selectionLists.finalizedAt,
        createdByName: users.name,
      })
      .from(selectionLists)
      .innerJoin(users, eq(users.id, selectionLists.createdBy))
      .where(eq(selectionLists.eventId, event.id))
      .orderBy(desc(selectionLists.version));
    if (lists.length === 0) return [];
    const counts = await this.db
      .select({
        listId: selectionEntries.listId,
        outcome: selectionEntries.outcome,
        total: sql<number>`count(*)::int`,
        manual: sql<number>`(count(*) filter (where ${selectionEntries.isManual}))::int`,
      })
      .from(selectionEntries)
      .where(eq(selectionEntries.eventId, event.id))
      .groupBy(selectionEntries.listId, selectionEntries.outcome);
    const draftIds = lists.filter((list) => list.status === 'draft').map((list) => list.id);
    const draftRows = draftIds.length
      ? await this.db
          .select({
            listId: selectionEntries.listId,
            id: selectionEntries.id,
            outcome: selectionEntries.outcome,
            isManual: selectionEntries.isManual,
            manualReason: selectionEntries.manualReason,
          })
          .from(selectionEntries)
          .where(and(eq(selectionEntries.eventId, event.id), inArray(selectionEntries.listId, draftIds)))
      : [];
    return lists.map((list) => {
      const own = counts.filter((row) => row.listId === list.id);
      const count = (outcome: string) => own.find((row) => row.outcome === outcome)?.total ?? 0;
      return {
        ...list,
        selected: count('selected'),
        waitlisted: count('waitlisted'),
        rejected: count('rejected'),
        /** Elle taşınmış kayıtlar: taslağın yerine yenisi açılırsa bunlar kaybolur. */
        manual: own.reduce((sum, row) => sum + row.manual, 0),
        /** Yalnızca taslakta: yeni liste açarken "gördüğüm taslak bu" kanıtı (createSelectionListSchema.expectedDraft). */
        revision:
          list.status === 'draft' ? entriesRevision(draftRows.filter((row) => row.listId === list.id)) : null,
      };
    });
  }

  async detail(event: EventContext, listId: string) {
    const list = await this.findList(this.db, event.id, listId);
    const [entries, criteriaRows, quotas, settings, [set], [creator], [final]] = await Promise.all([
      this.loadEntries(this.db, event.id, list.id),
      this.db
        .select({
          id: criteria.id,
          name: criteria.name,
          weight: criteria.weight,
          minScore: criteria.minScore,
          maxScore: criteria.maxScore,
        })
        .from(criteria)
        .where(and(eq(criteria.eventId, event.id), eq(criteria.setId, list.criteriaSetId)))
        .orderBy(asc(criteria.position)),
      this.db
        .select({
          category: categoryQuotas.category,
          capacity: categoryQuotas.capacity,
          waitlistCapacity: categoryQuotas.waitlistCapacity,
        })
        .from(categoryQuotas)
        .where(eq(categoryQuotas.eventId, event.id)),
      readSettings(this.db, event.id),
      this.db
        .select({ version: criteriaSets.version })
        .from(criteriaSets)
        .where(eq(criteriaSets.id, list.criteriaSetId)),
      this.db.select({ name: users.name }).from(users).where(eq(users.id, list.createdBy)),
      this.db
        .select({ id: selectionLists.id })
        .from(selectionLists)
        .where(and(eq(selectionLists.eventId, event.id), eq(selectionLists.status, 'final'))),
    ]);
    // Düzeltme taslağında eksik değerlendirme kontrolü yoktur: içindeki herkes zaten karara bağlanmıştı.
    const correction = list.status === 'draft' && Boolean(final);
    const pendingCheck = list.status === 'draft' && !correction;
    const gathered = pendingCheck ? await this.gather(this.db, event.id, list.criteriaSetId) : undefined;
    const missing = gathered?.missing ?? [];
    // Taslak açıldıktan sonra kendi puanını tamamlayan (ya da süreçten çıkan) başvuru olduysa liste güncel değildir.
    let stale = false;
    if (gathered) {
      const active = await findActiveSet(this.db, event.id);
      stale = active?.id !== list.criteriaSetId || !sameMembers(entries, gathered.ready);
    }
    return {
      id: list.id,
      version: list.version,
      status: list.status,
      reason: list.reason,
      createdAt: list.createdAt,
      finalizedAt: list.finalizedAt,
      createdByName: creator?.name ?? null,
      correction,
      criteriaSet: { id: list.criteriaSetId, version: set?.version ?? 0 },
      criteria: criteriaRows,
      settings: { scoreThreshold: settings.scoreThreshold, scoreGapAlert: settings.scoreGapAlert },
      quotas,
      entries,
      missing,
      /** true: taslak, şu anki listeye girebilecek adaylarla uyuşmuyor; kesinleştirmeden önce yeniden hesaplanmalı. */
      stale,
    };
  }

  /**
   * Elle değişiklik: asil ↔ yedek ↔ ret. Gerekçe zorunlu, kayıt "elle" işaretlenir, denetim kaydı yazılır.
   * Kontenjan dolu olan gruba kimse eklenemez: önce oradan biri çıkarılır. Sıra numarası hesaplanan sıradır, değişmez.
   */
  async moveEntry(actor: Actor, event: EventContext, listId: string, entryId: string, input: MoveEntryInput) {
    await this.db.transaction(async (tx) => {
      await lockEvent(tx, event.id);
      const list = await this.findList(tx, event.id, listId, true);
      if (list.status !== 'draft') {
        throw invalidState(
          'Yalnızca taslak liste değiştirilir. Kesinleşmiş listeyi düzeltmek için yeni sürüm aç.',
        );
      }
      const [entry] = await tx
        .select()
        .from(selectionEntries)
        .where(
          and(
            eq(selectionEntries.id, entryId),
            eq(selectionEntries.listId, list.id),
            eq(selectionEntries.eventId, event.id),
          ),
        )
        .for('update');
      if (!entry) throw notFound('Liste kaydı');
      if (entry.outcome === input.outcome) throw invalidState('Kayıt zaten bu grupta.');

      if (input.outcome !== 'rejected') {
        const [quota] = await tx
          .select()
          .from(categoryQuotas)
          .where(and(eq(categoryQuotas.eventId, event.id), eq(categoryQuotas.category, entry.category)));
        const limit = input.outcome === 'selected' ? (quota?.capacity ?? 0) : (quota?.waitlistCapacity ?? 0);
        const [used] = await tx
          .select({ total: sql<number>`count(*)::int` })
          .from(selectionEntries)
          .where(
            and(
              eq(selectionEntries.listId, list.id),
              eq(selectionEntries.category, entry.category),
              eq(selectionEntries.outcome, input.outcome),
            ),
          );
        if ((used?.total ?? 0) >= limit) {
          throw invalidState(
            `${CATEGORY_LABELS[entry.category]} ${OUTCOME_LABELS[input.outcome].toLocaleLowerCase('tr')} kontenjanı dolu (${limit}). Önce gruptan birini çıkar.`,
          );
        }
      }
      await tx
        .update(selectionEntries)
        .set({ outcome: input.outcome, isManual: true, manualReason: input.reason })
        .where(eq(selectionEntries.id, entry.id));
      await this.audit.record(tx, actor, {
        action: 'selection_entry.moved',
        entityType: 'application',
        entityId: entry.applicationId,
        eventId: event.id,
        reason: input.reason,
        details: { listId: list.id, version: list.version, from: entry.outcome, to: input.outcome },
      });
    });
  }

  /**
   * Kesinleştirme. Eksik değerlendirme varsa reddedilir; gerekçeyle zorlanabilir. Liste dondurulur ve başvuruların
   * durumları (kendi durum makinesinin izin verdiği ölçüde) listeye uydurulur. Önceki kesin liste 'superseded' olur.
   */
  async finalize(actor: Actor, event: EventContext, listId: string, input: FinalizeListInput) {
    return this.db.transaction(async (tx) => {
      await lockEvent(tx, event.id);
      const list = await this.findList(tx, event.id, listId, true);
      if (list.status !== 'draft') throw invalidState('Yalnızca taslak liste kesinleştirilir.');
      const [previous] = await tx
        .select()
        .from(selectionLists)
        .where(and(eq(selectionLists.eventId, event.id), eq(selectionLists.status, 'final')))
        .for('update');
      const entries = await tx.select().from(selectionEntries).where(eq(selectionEntries.listId, list.id));
      if (entries.length === 0) throw invalidState('Boş liste kesinleştirilemez.');

      let missingCount = 0;
      if (!previous) {
        const active = await requireActiveSet(tx, event.id, 'share');
        if (active.id !== list.criteriaSetId) {
          throw invalidState('Ölçüt sürümü değişti. Listeyi yeniden oluşturmalısın.');
        }
        // Taslak açıldıktan sonra puanını tamamlayan adayın listede olmaması, eksik sayısının düşmesine
        // rağmen onu karar dışı bırakırdı. Üye kümesi şimdiki hesapla uyuşmuyorsa önce yeniden hesaplanır.
        const gathered = await this.gather(tx, event.id, active.id);
        if (!sameMembers(entries, gathered.ready)) {
          throw invalidState(
            'Liste güncel değil, yeniden hesapla: taslak açıldıktan sonra değerlendirmesi tamamlanan ya da süreçten çıkan başvurular var.',
          );
        }
        missingCount = gathered.missing.length;
        if (missingCount > 0 && !input.force) {
          throw invalidState(
            `${missingCount} başvurunun değerlendirmesi eksik. Yine de kesinleştirmek istersen gerekçe yazıp zorla.`,
          );
        }
      }

      const before = previous
        ? new Map(
            (await tx.select().from(selectionEntries).where(eq(selectionEntries.listId, previous.id))).map(
              (entry) => [entry.applicationId, entry.outcome],
            ),
          )
        : undefined;
      const { applied, skipped } = await this.applyToApplications(
        tx,
        actor,
        event.id,
        list.version,
        entries,
        before,
      );

      // Önce eski kesin liste kapanır: etkinlikte aynı anda tek kesin liste olabilir (kısmi benzersiz dizin).
      if (previous) {
        await tx
          .update(selectionLists)
          .set({ status: 'superseded' })
          .where(eq(selectionLists.id, previous.id));
      }
      await tx
        .update(selectionLists)
        .set({ status: 'final', finalizedBy: actor.userId, finalizedAt: sql`now()` })
        .where(eq(selectionLists.id, list.id));

      const forced = input.force && missingCount > 0;
      await this.audit.record(tx, actor, {
        action: 'selection_list.finalized',
        entityType: 'selection_list',
        entityId: list.id,
        eventId: event.id,
        reason: forced ? input.reason : undefined,
        details: {
          version: list.version,
          supersedes: previous?.version ?? null,
          applied,
          skipped: skipped.length,
          missing: missingCount,
          forced,
        },
      });
      return { id: list.id, version: list.version, applied, skipped, missingCount, forced };
    });
  }

  /** Dışa aktarma: CSV dosyasının içeriği ve adı. İndirme denetim kaydına yazılır. */
  async exportCsv(actor: Actor, event: EventContext, listId: string) {
    const list = await this.findList(this.db, event.id, listId);
    const entries = (await this.loadEntries(this.db, event.id, list.id)).sort(
      (a, b) =>
        a.category.localeCompare(b.category) ||
        OUTCOME_ORDER[a.outcome] - OUTCOME_ORDER[b.outcome] ||
        a.rank - b.rank,
    );
    const rows = entries.map((entry) => [
      CATEGORY_LABELS[entry.category],
      OUTCOME_LABELS[entry.outcome],
      entry.rank,
      entry.applicationNumber,
      entry.fullName ?? '',
      entry.classYear,
      entry.gpa,
      entry.score,
      entry.breakdown.base ?? null,
      (entry.breakdown.priorityClassPoints ?? 0) + (entry.breakdown.previousRejectionPoints ?? 0),
      entryFlags(entry).join(', '),
      entry.manualReason ?? '',
    ]);
    await this.db.transaction((tx) =>
      this.audit.record(tx, actor, {
        action: 'selection_list.exported',
        entityType: 'selection_list',
        entityId: list.id,
        eventId: event.id,
        details: { version: list.version, status: list.status, rows: rows.length },
      }),
    );
    const header = [
      'Kategori',
      'Sonuç',
      'Sıra',
      'Başvuru no',
      'Ad soyad',
      'Sınıf',
      'Not ortalaması',
      'Toplam puan',
      'Temel puan',
      'Öncelik puanı',
      'İşaretler',
      'Elle değişiklik gerekçesi',
    ];
    return { filename: `secim-listesi-v${list.version}.csv`, content: toCsv([header, ...rows]) };
  }

  /** Listeyi, etkinliğe ait olduğunu doğrulayarak okur. Başka etkinliğin listesi "bulunamadı" döner. */
  private async findList(db: DbOrTx, eventId: string, listId: string, lock = false) {
    const query = db
      .select()
      .from(selectionLists)
      .where(and(eq(selectionLists.id, listId), eq(selectionLists.eventId, eventId)))
      .$dynamic();
    const [list] = await (lock ? query.for('update') : query);
    if (!list) throw notFound('Liste');
    return list;
  }

  private loadEntries(db: DbOrTx, eventId: string, listId: string) {
    return db
      .select({
        id: selectionEntries.id,
        applicationId: selectionEntries.applicationId,
        applicationNumber: applications.number,
        applicationStatus: applications.status,
        fullName: applications.fullName,
        classYear: applications.classYear,
        gpa: applications.gpa,
        category: selectionEntries.category,
        outcome: selectionEntries.outcome,
        rank: selectionEntries.rank,
        score: selectionEntries.score,
        breakdown: selectionEntries.breakdown,
        isManual: selectionEntries.isManual,
        manualReason: selectionEntries.manualReason,
      })
      .from(selectionEntries)
      .innerJoin(applications, eq(applications.id, selectionEntries.applicationId))
      .where(and(eq(selectionEntries.eventId, eventId), eq(selectionEntries.listId, listId)))
      .orderBy(asc(selectionEntries.category), asc(selectionEntries.rank));
  }

  /**
   * Listeye şu an girebilecek adaylar ve girmesi beklenenler. Gerekli sayıda gönderilmiş puanı olmayan başvurular
   * `missing` olur; hiçbir değerlendirici atanmamış doğrulanmış başvurular da buna dahildir (puanları 0/gerekli).
   * Hem hesaplama hem "taslak hâlâ güncel mi" kontrolü aynı tanımı kullanır.
   */
  private async gather(db: DbOrTx, eventId: string, setId: string) {
    const settings = await readSettings(db, eventId);
    const required = settings.evaluatorsPerApplication;
    // İşlem tek bağlantıdır: sorgular aynı anda değil sırayla atılır.
    const criteriaRows = await db
      .select({
        id: criteria.id,
        minScore: criteria.minScore,
        maxScore: criteria.maxScore,
        weight: criteria.weight,
      })
      .from(criteria)
      .where(and(eq(criteria.eventId, eventId), eq(criteria.setId, setId)));
    const progress = await loadProgress(db, eventId, setId, AWAITING_SCORES);
    const complete = progress.filter((row) => row.submitted >= required);
    const missing = progress.filter((row) => row.submitted < required).map((row) => ({ ...row, required }));
    const ids = complete.map((row) => row.applicationId);

    const people =
      ids.length === 0
        ? []
        : await db
            .select({
              id: applications.id,
              number: applications.number,
              category: applications.category,
              classYear: applications.classYear,
              gpa: applications.gpa,
              submittedAt: applications.submittedAt,
            })
            .from(applications)
            .where(inArray(applications.id, ids));
    const scoreRows =
      ids.length === 0
        ? []
        : await db
            .select({
              applicationId: evaluatorAssignments.applicationId,
              assignmentId: evaluatorAssignments.id,
              criterionId: evaluationScores.criterionId,
              score: evaluationScores.score,
            })
            .from(evaluatorAssignments)
            .innerJoin(evaluationScores, eq(evaluationScores.assignmentId, evaluatorAssignments.id))
            .where(
              and(
                eq(evaluatorAssignments.eventId, eventId),
                eq(evaluatorAssignments.criteriaSetId, setId),
                eq(evaluatorAssignments.status, 'submitted'),
                inArray(evaluatorAssignments.applicationId, ids),
              ),
            );

    const evaluations = new Map<string, Map<string, Record<string, number>>>();
    for (const row of scoreRows) {
      const perApplication = evaluations.get(row.applicationId) ?? new Map<string, Record<string, number>>();
      const scores = perApplication.get(row.assignmentId) ?? {};
      scores[row.criterionId] = row.score;
      perApplication.set(row.assignmentId, scores);
      evaluations.set(row.applicationId, perApplication);
    }
    const candidates = people.flatMap((person): RankingCandidate[] => {
      if (
        person.category === null ||
        person.classYear === null ||
        person.gpa === null ||
        !person.submittedAt
      ) {
        return [];
      }
      // Eksik ölçütlü (bozuk) değerlendirme sayılmaz.
      const full = [...(evaluations.get(person.id)?.values() ?? [])].filter((scores) =>
        criteriaRows.every((criterion) => criterion.id in scores),
      );
      return [
        {
          applicationId: person.id,
          number: person.number,
          category: person.category,
          classYear: person.classYear,
          gpa: person.gpa,
          submittedAt: person.submittedAt,
          previousRejection: false,
          evaluations: full,
        },
      ];
    });
    const ready = candidates.filter((candidate) => candidate.evaluations.length >= required);
    for (const candidate of candidates) {
      if (candidate.evaluations.length >= required) continue;
      const row = complete.find((item) => item.applicationId === candidate.applicationId);
      if (row) missing.push({ ...row, submitted: candidate.evaluations.length, required });
    }
    return {
      settings,
      criteriaRows,
      ready,
      missing: missing.sort((a, b) => a.number - b.number),
    };
  }

  /** Puanlardan liste hesaplar. Gerekli sayıda gönderilmiş puanı olmayan başvurular listeye girmez, raporlanır. */
  private async compute(tx: Tx, eventId: string): Promise<Plan> {
    const set = await requireActiveSet(tx, eventId, 'share');
    const { settings, criteriaRows, ready: unmarked, missing } = await this.gather(tx, eventId, set.id);
    if (unmarked.length === 0) {
      throw invalidState('Listeye alınacak başvuru yok: hiçbir başvurunun değerlendirmesi tamamlanmadı.');
    }
    const rejected = await findPreviousRejections(
      tx,
      eventId,
      unmarked.map((candidate) => candidate.applicationId),
    );
    const ready = unmarked.map((candidate) => ({
      ...candidate,
      previousRejection: rejected.has(candidate.applicationId),
    }));
    const quotaRows = await tx.select().from(categoryQuotas).where(eq(categoryQuotas.eventId, eventId));

    const none: RankingQuota = { capacity: 0, waitlistCapacity: 0 };
    const quotas = {
      programmer: quotaRows.find((quota) => quota.category === 'programmer') ?? none,
      designer: quotaRows.find((quota) => quota.category === 'designer') ?? none,
    };
    const entries: RankedEntry[] = rankCandidates(ready, criteriaRows, settings, quotas);
    return { setId: set.id, entries, missing };
  }

  /** Liste kesinleşince başvuru durumlarını listeye uydurur; izin verilmeyen geçişleri yapmaz, raporlar. */
  private async applyToApplications(
    tx: Tx,
    actor: Actor,
    eventId: string,
    version: number,
    entries: readonly (typeof selectionEntries.$inferSelect)[],
    before?: ReadonlyMap<string, (typeof selectionEntries.$inferSelect)['outcome']>,
  ) {
    const rows = await tx
      .select({ id: applications.id, number: applications.number, status: applications.status })
      .from(applications)
      .where(
        and(
          eq(applications.eventId, eventId),
          inArray(
            applications.id,
            entries.map((entry) => entry.applicationId),
          ),
        ),
      )
      .orderBy(asc(applications.id))
      .for('update');
    const byId = new Map(rows.map((row) => [row.id, row]));
    const skipped: SkippedChange[] = [];
    let applied = 0;
    for (const entry of [...entries].sort((a, b) => a.applicationId.localeCompare(b.applicationId))) {
      const application = byId.get(entry.applicationId);
      if (!application) continue;
      // Önceki kesin listede de aynı sonuçtaysa değişen bir şey yok.
      if (before?.get(entry.applicationId) === entry.outcome) continue;
      const to: ApplicationStatus = entry.outcome;
      if (application.status === to) continue;
      const change = {
        applicationId: application.id,
        applicationNumber: application.number,
        from: application.status,
        to,
      };
      if (!FOLLOWS_LIST.includes(application.status)) {
        skipped.push({
          ...change,
          reason: 'Başvuru listeden sonraki bir aşamaya geçmiş; kendiliğinden değiştirilmedi.',
        });
        continue;
      }
      if (!canTransition(application.status, to)) {
        skipped.push({ ...change, reason: 'Durum makinesi bu geçişe izin vermiyor.' });
        continue;
      }
      await tx.update(applications).set({ status: to }).where(eq(applications.id, application.id));
      await tx.insert(applicationStatusHistory).values({
        eventId,
        applicationId: application.id,
        fromStatus: application.status,
        toStatus: to,
        actorId: actor.userId,
        reason: `Seçim listesi kesinleşti (sürüm ${version})`,
      });
      applied += 1;
    }
    return { applied, skipped: skipped.sort((a, b) => a.applicationNumber - b.applicationNumber) };
  }
}

/** Taslağın adayları, şu an listeye girebilecek adaylarla aynı mı (sıra ve sonuç önemli değil)? */
function sameMembers(
  entries: readonly { applicationId: string }[],
  ready: readonly { applicationId: string }[],
): boolean {
  if (entries.length !== ready.length) return false;
  const current = new Set(ready.map((candidate) => candidate.applicationId));
  return entries.every((entry) => current.has(entry.applicationId));
}

/** Listede ve dışa aktarmada gösterilen işaretler; hepsi dökümden ve elle değişiklik kaydından türer. */
export function entryFlags(entry: { breakdown: Record<string, number>; isManual: boolean }): string[] {
  return [
    entry.breakdown.disputed === 1 ? 'Tartışmalı' : null,
    entry.breakdown.previousRejection === 1 ? 'Önceki ret' : null,
    entry.breakdown.priorityClass === 1 ? 'Öncelikli sınıf' : null,
    entry.isManual ? 'Elle değiştirildi' : null,
  ].filter((flag): flag is string => flag !== null);
}
