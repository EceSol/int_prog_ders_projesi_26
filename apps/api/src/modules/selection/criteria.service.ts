import type { CreateCriteriaSetInput, ReplaceCriteriaInput } from '@gamejam/shared';
import { Inject, Injectable } from '@nestjs/common';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import type { Actor, EventContext } from '../../common/access/access.js';
import { AuditService } from '../../common/audit/audit.service.js';
import { AppError, conflict, invalidState, notFound } from '../../common/errors/app-error.js';
import { DB, type Db, type Tx } from '../../db/client.js';
import { criteria, criteriaSets, evaluatorAssignments, applications } from '../../db/schema/index.js';
import { lockEvent } from './selection.helpers.js';

export interface CriterionView {
  id: string;
  name: string;
  description: string;
  minScore: number;
  maxScore: number;
  weight: number;
  position: number;
}

export interface CriteriaSetView {
  id: string;
  version: number;
  status: 'draft' | 'active' | 'retired';
  lockedAt: Date | null;
  createdAt: Date;
  /** Ağırlıkların toplamı; etkinleştirmek için 100 olmalı. */
  weightTotal: number;
  criteria: CriterionView[];
}

@Injectable()
export class CriteriaService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly audit: AuditService,
  ) {}

  async list(event: EventContext): Promise<CriteriaSetView[]> {
    const sets = await this.db
      .select()
      .from(criteriaSets)
      .where(and(eq(criteriaSets.eventId, event.id), eq(criteriaSets.kind, 'selection')))
      .orderBy(desc(criteriaSets.version));
    if (sets.length === 0) return [];
    const rows = await this.db
      .select()
      .from(criteria)
      .where(
        and(
          eq(criteria.eventId, event.id),
          inArray(
            criteria.setId,
            sets.map((set) => set.id),
          ),
        ),
      )
      .orderBy(asc(criteria.position), asc(criteria.name));
    return sets.map((set) => {
      const own = rows
        .filter((row) => row.setId === set.id)
        .map(({ id, name, description, minScore, maxScore, weight, position }) => ({
          id,
          name,
          description,
          minScore,
          maxScore,
          weight,
          position,
        }));
      return {
        id: set.id,
        version: set.version,
        status: set.status,
        lockedAt: set.lockedAt,
        createdAt: set.createdAt,
        weightTotal: own.reduce((sum, criterion) => sum + criterion.weight, 0),
        criteria: own,
      };
    });
  }

  /** Yeni taslak sürüm. Aynı anda tek taslak olur; istenirse aktif kümenin ölçütleri kopyalanır. */
  async create(actor: Actor, event: EventContext, input: CreateCriteriaSetInput) {
    return this.db.transaction(async (tx) => {
      await lockEvent(tx, event.id);
      const sets = await tx
        .select({ id: criteriaSets.id, version: criteriaSets.version, status: criteriaSets.status })
        .from(criteriaSets)
        .where(and(eq(criteriaSets.eventId, event.id), eq(criteriaSets.kind, 'selection')))
        .for('update');
      if (sets.some((set) => set.status === 'draft')) {
        throw conflict('Zaten bir taslak ölçüt kümesi var. Onu düzenle ya da etkinleştir.');
      }
      const version = Math.max(0, ...sets.map((set) => set.version)) + 1;
      const [created] = await tx
        .insert(criteriaSets)
        .values({ eventId: event.id, kind: 'selection', version, createdBy: actor.userId })
        .returning({ id: criteriaSets.id, version: criteriaSets.version });
      if (!created) throw new Error('Ölçüt kümesi kaydı dönmedi');

      const active = sets.find((set) => set.status === 'active');
      if (input.copyFromActive && active) {
        const source = await tx
          .select()
          .from(criteria)
          .where(and(eq(criteria.eventId, event.id), eq(criteria.setId, active.id)))
          .orderBy(asc(criteria.position));
        if (source.length > 0) {
          await tx.insert(criteria).values(
            source.map(({ name, description, minScore, maxScore, weight, position }) => ({
              eventId: event.id,
              setId: created.id,
              name,
              description,
              minScore,
              maxScore,
              weight,
              position,
            })),
          );
        }
      }
      await this.audit.record(tx, actor, {
        action: 'criteria_set.created',
        entityType: 'criteria_set',
        entityId: created.id,
        eventId: event.id,
        details: { version, copiedFromVersion: input.copyFromActive ? (active?.version ?? null) : null },
      });
      return created;
    });
  }

  /** Taslak kümenin ölçütlerini baştan yazar. Etkin, eski ve kilitli kümeler değiştirilemez. */
  async replace(actor: Actor, event: EventContext, setId: string, input: ReplaceCriteriaInput) {
    await this.db.transaction(async (tx) => {
      await lockEvent(tx, event.id);
      const set = await this.lockSet(tx, event.id, setId);
      if (set.lockedAt) {
        throw invalidState('Bu küme kilitli: ilk puan gönderildi. Değişiklik için yeni sürüm oluştur.');
      }
      if (set.status !== 'draft') {
        throw invalidState('Yalnızca taslak küme düzenlenir. Değişiklik için yeni sürüm oluştur.');
      }
      await tx.delete(criteria).where(and(eq(criteria.eventId, event.id), eq(criteria.setId, setId)));
      await tx.insert(criteria).values(
        input.criteria.map((criterion, position) => ({
          eventId: event.id,
          setId,
          name: criterion.name,
          description: criterion.description,
          minScore: criterion.minScore,
          maxScore: criterion.maxScore,
          weight: criterion.weight,
          position,
        })),
      );
      await this.audit.record(tx, actor, {
        action: 'criteria_set.updated',
        entityType: 'criteria_set',
        entityId: setId,
        eventId: event.id,
        details: { version: set.version, criteriaCount: input.criteria.length },
      });
    });
  }

  /**
   * Taslağı etkinleştirir, önceki aktif kümeyi eski sürüme çevirir. Eski sürümle verilmiş puanlar artık
   * sıralamaya girmez; değerlendirme yapılmış başvurular için aynı kişilere yeni sürümden bekleyen atama açılır.
   */
  async activate(actor: Actor, event: EventContext, setId: string) {
    return this.db.transaction(async (tx) => {
      await lockEvent(tx, event.id);
      const set = await this.lockSet(tx, event.id, setId);
      if (set.status !== 'draft') throw invalidState('Yalnızca taslak küme etkinleştirilir.');

      const rows = await tx
        .select({ weight: criteria.weight })
        .from(criteria)
        .where(and(eq(criteria.eventId, event.id), eq(criteria.setId, setId)));
      const total = rows.reduce((sum, row) => sum + row.weight, 0);
      if (rows.length === 0 || total !== 100) {
        const message =
          rows.length === 0
            ? 'Önce ölçüt ekle: boş küme etkinleştirilemez.'
            : `Ağırlıkların toplamı 100 olmalı (şu an ${total}).`;
        throw new AppError('VALIDATION_FAILED', message, { weight: [message] });
      }

      const [previous] = await tx
        .select({ id: criteriaSets.id, version: criteriaSets.version })
        .from(criteriaSets)
        .where(
          and(
            eq(criteriaSets.eventId, event.id),
            eq(criteriaSets.kind, 'selection'),
            eq(criteriaSets.status, 'active'),
          ),
        );
      // Önce eskisi kapanır: aynı anda iki aktif küme olamaz (kısmi benzersiz dizin).
      if (previous)
        await tx.update(criteriaSets).set({ status: 'retired' }).where(eq(criteriaSets.id, previous.id));
      await tx.update(criteriaSets).set({ status: 'active' }).where(eq(criteriaSets.id, setId));

      const carriedOver = previous ? await this.reopenAssignments(tx, event.id, previous.id, setId) : 0;
      await this.audit.record(tx, actor, {
        action: 'criteria_set.activated',
        entityType: 'criteria_set',
        entityId: setId,
        eventId: event.id,
        details: { version: set.version, previousVersion: previous?.version ?? null, carriedOver },
      });
      return { carriedOver };
    });
  }

  /** Eski sürümde atanmış (çekilmemiş) değerlendiricilere, hâlâ değerlendirmede olan başvurular için yeni sürümden bekleyen atama. */
  private async reopenAssignments(tx: Tx, eventId: string, oldSetId: string, newSetId: string) {
    const previous = await tx
      .select({
        applicationId: evaluatorAssignments.applicationId,
        evaluatorId: evaluatorAssignments.evaluatorId,
      })
      .from(evaluatorAssignments)
      .innerJoin(applications, eq(applications.id, evaluatorAssignments.applicationId))
      .where(
        and(
          eq(evaluatorAssignments.eventId, eventId),
          eq(evaluatorAssignments.criteriaSetId, oldSetId),
          inArray(evaluatorAssignments.status, ['pending', 'submitted']),
          eq(applications.status, 'in_review'),
        ),
      );
    if (previous.length === 0) return 0;
    const inserted = await tx
      .insert(evaluatorAssignments)
      .values(previous.map((row) => ({ eventId, criteriaSetId: newSetId, ...row })))
      .onConflictDoNothing()
      .returning({ id: evaluatorAssignments.id });
    return inserted.length;
  }

  /** Etkinliğin bütün seçim kümeleri kilitlenir; kümenin bu etkinliğe ait olduğu da burada doğrulanır. */
  private async lockSet(tx: Tx, eventId: string, setId: string) {
    const sets = await tx
      .select()
      .from(criteriaSets)
      .where(and(eq(criteriaSets.eventId, eventId), eq(criteriaSets.kind, 'selection')))
      .for('update');
    const set = sets.find((candidate) => candidate.id === setId);
    if (!set) throw notFound('Ölçüt kümesi');
    return set;
  }
}
