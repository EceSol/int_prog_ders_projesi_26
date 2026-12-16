import type { ActivateCriteriaSetInput, CreateCriteriaSetInput, ReplaceCriteriaInput } from '@gamejam/shared';
import { Inject, Injectable } from '@nestjs/common';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import type { Actor, EventContext } from '../../common/access/access.js';
import { AuditService } from '../../common/audit/audit.service.js';
import { AppError, conflict, invalidState, notFound } from '../../common/errors/app-error.js';
import { DB, type Db, type Tx } from '../../db/client.js';
import {
  awardCategories,
  awards,
  criteria,
  criteriaSets,
  gameVersions,
  juryEvaluations,
} from '../../db/schema/index.js';
import { lockEventForWrite } from '../events/event-lock.js';
import { type CriteriaSetView, criteriaRevision } from '../selection/criteria.service.js';
import { JURY_KIND, readResultsClock } from './jury.helpers.js';

/**
 * Jüri ölçütleri: aday seçimindeki gibi sürümlü kümeler. Ağırlıkların toplamı 100 olmadan küme etkinleşmez;
 * ilk puan gönderilince küme kilitlenir, değişiklik yeni sürümle yapılır. Her ölçütün puan aralığı ve ağırlığı
 * veritabanında da denetlenir (criteria_weight_check, criteria_range_check).
 */
@Injectable()
export class JuryCriteriaService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly audit: AuditService,
  ) {}

  async list(event: EventContext): Promise<CriteriaSetView[]> {
    const sets = await this.db
      .select()
      .from(criteriaSets)
      .where(and(eq(criteriaSets.eventId, event.id), eq(criteriaSets.kind, JURY_KIND)))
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
        revision: criteriaRevision(set.id, own),
        criteria: own,
      };
    });
  }

  /** Yeni taslak sürüm. Aynı anda tek taslak olur; istenirse etkin kümenin ölçütleri kopyalanır. */
  async create(actor: Actor, event: EventContext, input: CreateCriteriaSetInput) {
    return this.db.transaction(async (tx) => {
      await lockEventForWrite(tx, event.id);
      const sets = await tx
        .select({ id: criteriaSets.id, version: criteriaSets.version, status: criteriaSets.status })
        .from(criteriaSets)
        .where(and(eq(criteriaSets.eventId, event.id), eq(criteriaSets.kind, JURY_KIND)))
        .for('update');
      if (sets.some((set) => set.status === 'draft')) {
        throw conflict('Zaten bir taslak ölçüt kümesi var. Onu düzenle ya da etkinleştir.');
      }
      const version = Math.max(0, ...sets.map((set) => set.version)) + 1;
      const [created] = await tx
        .insert(criteriaSets)
        .values({ eventId: event.id, kind: JURY_KIND, version, createdBy: actor.userId })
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
        action: 'jury_criteria_set.created',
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
    return this.db.transaction(async (tx) => {
      await lockEventForWrite(tx, event.id);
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
        action: 'jury_criteria_set.updated',
        entityType: 'criteria_set',
        entityId: setId,
        eventId: event.id,
        details: { version: set.version, criteriaCount: input.criteria.length },
      });
      return {
        revision: criteriaRevision(
          setId,
          input.criteria.map((criterion, position) => ({ ...criterion, position })),
        ),
      };
    });
  }

  /**
   * Taslağı etkinleştirir, önceki etkin kümeyi eski sürüme çevirir. Eski sürümle verilmiş puanlar sıralamaya
   * girmez (silinmez, saklanır); aynı jüri üyeleri için yeni sürümden boş değerlendirmeler açılır.
   */
  async activate(actor: Actor, event: EventContext, setId: string, input: ActivateCriteriaSetInput) {
    return this.db.transaction(async (tx) => {
      await lockEventForWrite(tx, event.id);
      const set = await this.lockSet(tx, event.id, setId);
      if (set.status !== 'draft') throw invalidState('Yalnızca taslak küme etkinleştirilir.');
      // Açıklanmış ya da belirlenmiş jüri sonuçları, onları üreten ölçütlerle birlikte korunur.
      if ((await readResultsClock(tx, event.id)).announced) {
        throw invalidState('Sonuçlar açıklandı; jüri ölçütleri değiştirilemez.');
      }
      const [juryAward] = await tx
        .select({ id: awards.id })
        .from(awards)
        .innerJoin(
          awardCategories,
          and(eq(awardCategories.id, awards.categoryId), eq(awardCategories.eventId, awards.eventId)),
        )
        .where(and(eq(awards.eventId, event.id), eq(awardCategories.kind, 'jury')))
        .limit(1);
      if (juryAward) {
        throw invalidState('Jüri ödülleri belirlenmiş. Ölçütleri değiştirmeden önce kazananları temizle.');
      }

      const rows = await tx
        .select({
          name: criteria.name,
          description: criteria.description,
          minScore: criteria.minScore,
          maxScore: criteria.maxScore,
          weight: criteria.weight,
          position: criteria.position,
        })
        .from(criteria)
        .where(and(eq(criteria.eventId, event.id), eq(criteria.setId, setId)));
      // Kişi etkinleştirmeyi başka bir halini görerek istedi: taslak arada değiştiyse eski bakışla yayına alınmaz.
      if (criteriaRevision(setId, rows) !== input.revision) {
        throw conflict('Taslak sen bakarken değişti. Sayfayı yenileyip güncel ölçütleri gözden geçir.');
      }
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
            eq(criteriaSets.kind, JURY_KIND),
            eq(criteriaSets.status, 'active'),
          ),
        );
      // Önce eskisi kapanır: aynı anda iki etkin küme olamaz (kısmi benzersiz dizin).
      if (previous)
        await tx.update(criteriaSets).set({ status: 'retired' }).where(eq(criteriaSets.id, previous.id));
      await tx.update(criteriaSets).set({ status: 'active' }).where(eq(criteriaSets.id, setId));

      const carriedOver = previous ? await this.reopenEvaluations(tx, event.id, previous.id, setId) : 0;
      await this.audit.record(tx, actor, {
        action: 'jury_criteria_set.activated',
        entityType: 'criteria_set',
        entityId: setId,
        eventId: event.id,
        details: { version: set.version, previousVersion: previous?.version ?? null, carriedOver },
      });
      return { carriedOver };
    });
  }

  /** Eski sürümde atanmış jüri üyelerine, oyunların hâlâ kesin olan sürümü için yeni sürümden boş değerlendirme. */
  private async reopenEvaluations(tx: Tx, eventId: string, oldSetId: string, newSetId: string) {
    const previous = await tx
      .selectDistinct({
        gameVersionId: juryEvaluations.gameVersionId,
        jurorId: juryEvaluations.jurorId,
      })
      .from(juryEvaluations)
      .innerJoin(
        gameVersions,
        and(eq(gameVersions.id, juryEvaluations.gameVersionId), eq(gameVersions.eventId, eventId)),
      )
      .where(
        and(
          eq(juryEvaluations.eventId, eventId),
          eq(juryEvaluations.criteriaSetId, oldSetId),
          eq(gameVersions.isFinal, true),
        ),
      );
    if (previous.length === 0) return 0;
    const inserted = await tx
      .insert(juryEvaluations)
      .values(previous.map((row) => ({ eventId, criteriaSetId: newSetId, ...row })))
      .onConflictDoNothing()
      .returning({ id: juryEvaluations.id });
    return inserted.length;
  }

  /** Etkinliğin bütün jüri kümeleri kilitlenir; kümenin bu etkinliğe ait olduğu da burada doğrulanır. */
  private async lockSet(tx: Tx, eventId: string, setId: string) {
    const sets = await tx
      .select()
      .from(criteriaSets)
      .where(and(eq(criteriaSets.eventId, eventId), eq(criteriaSets.kind, JURY_KIND)))
      .for('update');
    const set = sets.find((candidate) => candidate.id === setId);
    if (!set) throw notFound('Ölçüt kümesi');
    return set;
  }
}
