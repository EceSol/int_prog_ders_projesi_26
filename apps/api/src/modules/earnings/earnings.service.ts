import {
  type ActualMinutesInput,
  type AdjustEarningInput,
  amountKurus,
  type ApproveEarningInput,
  earningTotalKurus,
  eventCostKurus,
  formatKurus,
  type PayEarningInput,
  type RateInput,
  totalsByUser,
} from '@gamejam/shared';
import { Inject, Injectable } from '@nestjs/common';
import { and, asc, desc, eq, inArray, isNull, type SQL, sql } from 'drizzle-orm';
import type { Actor, EventContext } from '../../common/access/access.js';
import { AuditService } from '../../common/audit/audit.service.js';
import { AppError, invalidState, notFound } from '../../common/errors/app-error.js';
import { databaseNow } from '../../common/time.js';
import { DB, type Db, type DbOrTx } from '../../db/client.js';
import {
  earningAdjustments,
  earnings,
  eventRoles,
  events,
  rateCards,
  trainings,
  trainingStaff,
  users,
} from '../../db/schema/index.js';
import { isOrganizer, loadTraining } from '../training/training-access.js';
import { buildCsv } from './csv.js';
import { resolveRate } from './rates.js';

export interface LedgerEntry {
  id: string;
  trainingId: string;
  trainingTitle: string;
  trainingStartsAt: Date;
  userId: string;
  userName: string;
  role: 'instructor' | 'assistant';
  plannedMinutes: number;
  actualMinutes: number | null;
  approvedMinutes: number | null;
  /** Düzeltmeler dahil bugünkü süre; onaylanmamışsa null. */
  effectiveMinutes: number | null;
  hourlyRateKurus: number | null;
  /** Onay anındaki tutar. Onaydan sonra hiç değişmez. */
  amountKurus: number | null;
  /** Düzeltme farklarının toplamı. */
  adjustmentKurus: number;
  /** Bugünkü tutar = onaylı tutar + düzeltme farkları (onaylanmamışsa 0). */
  totalKurus: number;
  status: 'pending' | 'approved' | 'paid';
  approvedAt: Date | null;
  paidAt: Date | null;
  paymentNote: string | null;
  adjustments: {
    id: string;
    previousMinutes: number;
    newMinutes: number;
    deltaKurus: number;
    reason: string;
    createdBy: string;
    createdAt: Date;
  }[];
}

const earningLocked = 'Onaylanmış hakediş değişmez. Süre farkı için düzeltme ekle.';

/**
 * Eğitmen hakedişi (yönerge §07). Kurallar:
 * - Ekip ataması hakediş satırını açar (planlanan süre = eğitim süresi); organizatör gerçekleşen süreyi girer ve onaylar.
 * - Onayda süre, o anki tarife ve tutar satıra kopyalanır; onaylı satır bir daha değişmez (tarife sonradan değişse de).
 * - Onaydan sonra süre farkı yalnızca düzeltme satırıyla (gerekçeli, denetim kaydıyla) eklenir.
 * - Bütün toplamlar tek defterden (`ledger`) hesaplanır: kişi toplamı, etkinlik maliyeti ve CSV aynı sayıyı verir.
 * - Eğitmen/yardımcı yalnızca kendi satırını görür; başkasınınki "bulunamadı" döner.
 * Kilit sırası: etkinlik → eğitim → hakediş. Tarife değişikliği etkinlik satırını FOR NO KEY UPDATE kilitler.
 */
@Injectable()
export class EarningsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly audit: AuditService,
  ) {}

  // ---------------------------------------------------------------- okuma

  async list(actor: Actor, event: EventContext) {
    const all = isOrganizer(actor, event);
    const items = await this.ledger(this.db, event.id, all ? {} : { userId: actor.userId });
    const names = new Map(items.map((item) => [item.userId, item.userName]));
    const people = [...totalsByUser(items)].map(([userId, totalKurus]) => ({
      userId,
      name: names.get(userId) ?? '',
      totalKurus,
    }));
    return {
      scope: all ? ('all' as const) : ('mine' as const),
      items,
      people: all ? people.sort((a, b) => a.name.localeCompare(b.name, 'tr')) : [],
      /** Listenin toplamı: organizatörde etkinlik maliyeti, öteki kişide kendi toplamı. */
      totalKurus: eventCostKurus(items),
    };
  }

  /** Başkasının satırı, olmayan satır ve başka etkinliğin satırı aynı cevabı alır (404). */
  async get(actor: Actor, event: EventContext, earningId: string) {
    const [entry] = await this.ledger(this.db, event.id, {
      earningId,
      ...(isOrganizer(actor, event) ? {} : { userId: actor.userId }),
    });
    if (!entry) throw notFound('Hakediş');
    return entry;
  }

  /** Organizatörün CSV'si. Dışa aktarma kişisel ve parasal veri içerdiği için denetim kaydına düşer. */
  async exportCsv(actor: Actor, event: EventContext): Promise<string> {
    const items = await this.ledger(this.db, event.id, {});
    const total = eventCostKurus(items);
    await this.db.transaction((tx) =>
      this.audit.record(tx, actor, {
        action: 'earnings.exported',
        entityType: 'event',
        entityId: event.id,
        eventId: event.id,
        details: { rows: items.length, totalKurus: total },
      }),
    );
    return buildCsv(items, total);
  }

  // ---------------------------------------------------------------- süre, onay, düzeltme, ödeme

  async setActual(actor: Actor, event: EventContext, earningId: string, input: ActualMinutesInput) {
    return this.db.transaction(async (tx) => {
      const earning = await this.lock(tx, event.id, earningId);
      if (earning.status !== 'pending') throw invalidState(earningLocked);
      await tx
        .update(earnings)
        .set({ actualMinutes: input.actualMinutes })
        .where(and(eq(earnings.id, earning.id), eq(earnings.status, 'pending')));
      return this.entry(tx, event.id, earningId);
    });
  }

  async approve(actor: Actor, event: EventContext, earningId: string, input: ApproveEarningInput) {
    return this.db.transaction(async (tx) => {
      const earning = await this.lock(tx, event.id, earningId);
      if (earning.status !== 'pending') throw invalidState(earningLocked);
      if (earning.actualMinutes === null) throw invalidState('Önce gerçekleşen süreyi gir.');
      const minutes = input.approvedMinutes ?? earning.actualMinutes;

      const target = await this.targetOf(tx, earning.trainingStaffId);
      const rate = await resolveRate(tx, event.id, {
        userId: earning.userId,
        trainingId: target.trainingId,
        role: target.role,
      });
      if (!rate) {
        throw invalidState('Bu kişi için geçerli bir tarife yok. Önce Tarifeler bölümünden ücret tanımla.');
      }
      const amount = amountKurus(minutes, rate.hourlyRateKurus);

      // Süre, tarife ve tutar satıra kopyalanır; sonraki tarife değişiklikleri bu satıra ulaşmaz.
      await tx
        .update(earnings)
        .set({
          status: 'approved',
          approvedMinutes: minutes,
          hourlyRateKurus: rate.hourlyRateKurus,
          amountKurus: amount,
          approvedBy: actor.userId,
          approvedAt: sql`clock_timestamp()`,
        })
        .where(and(eq(earnings.id, earning.id), eq(earnings.status, 'pending')));
      await this.audit.record(tx, actor, {
        action: 'earning.approved',
        entityType: 'earning',
        entityId: earning.id,
        eventId: event.id,
        details: {
          userId: earning.userId,
          plannedMinutes: earning.plannedMinutes,
          actualMinutes: earning.actualMinutes,
          approvedMinutes: minutes,
          hourlyRateKurus: rate.hourlyRateKurus,
          rateCardId: rate.id,
          amountKurus: amount,
        },
      });
      return this.entry(tx, event.id, earningId);
    });
  }

  /**
   * Onaylı (ya da ödenmiş) hakedişte süre değişikliği. Satırın kendisine dokunulmaz; fark ayrı satırdır.
   * Fark, onay anında kopyalanan saatlik ücretle hesaplanır: toplam = onaylı tutar + bütün farklar = yeni süre × ücret.
   */
  async adjust(actor: Actor, event: EventContext, earningId: string, input: AdjustEarningInput) {
    return this.db.transaction(async (tx) => {
      const earning = await this.lock(tx, event.id, earningId);
      if (
        earning.status === 'pending' ||
        earning.approvedMinutes === null ||
        earning.hourlyRateKurus === null
      ) {
        throw invalidState(
          'Düzeltme yalnızca onaylanmış hakedişe eklenir. Onaylanmamış satırda süreyi doğrudan değiştir.',
        );
      }
      const [last] = await tx
        .select({ newMinutes: earningAdjustments.newMinutes })
        .from(earningAdjustments)
        .where(eq(earningAdjustments.earningId, earning.id))
        .orderBy(desc(earningAdjustments.createdAt), desc(earningAdjustments.id))
        .limit(1);
      const previous = last?.newMinutes ?? earning.approvedMinutes;
      if (input.newMinutes === previous) throw invalidState('Süre zaten bu değerde.');
      const delta =
        amountKurus(input.newMinutes, earning.hourlyRateKurus) -
        amountKurus(previous, earning.hourlyRateKurus);
      await tx.insert(earningAdjustments).values({
        eventId: event.id,
        earningId: earning.id,
        previousMinutes: previous,
        newMinutes: input.newMinutes,
        deltaKurus: delta,
        reason: input.reason,
        createdBy: actor.userId,
        createdAt: sql`clock_timestamp()`, // Sıra gerçek zamana göredir: en son düzeltme hep sonuncudur.
      });
      await this.audit.record(tx, actor, {
        action: 'earning.adjusted',
        entityType: 'earning',
        entityId: earning.id,
        eventId: event.id,
        reason: input.reason,
        details: {
          userId: earning.userId,
          previousMinutes: previous,
          newMinutes: input.newMinutes,
          deltaKurus: delta,
        },
      });
      return this.entry(tx, event.id, earningId);
    });
  }

  async pay(actor: Actor, event: EventContext, earningId: string, input: PayEarningInput) {
    return this.db.transaction(async (tx) => {
      const earning = await this.lock(tx, event.id, earningId);
      if (earning.status === 'paid') throw invalidState('Bu hakediş zaten ödendi olarak işaretli.');
      if (earning.status !== 'approved') throw invalidState('Önce hakedişi onayla.');
      const now = await databaseNow(tx);
      if (input.paidAt.getTime() > now.getTime() + 24 * 3_600_000) {
        throw new AppError('VALIDATION_FAILED', 'Ödeme tarihi gelecekte olamaz.', {
          paidAt: ['Ödeme tarihi gelecekte olamaz'],
        });
      }
      await tx
        .update(earnings)
        .set({ status: 'paid', paidAt: input.paidAt, paymentNote: input.note })
        .where(and(eq(earnings.id, earning.id), eq(earnings.status, 'approved')));
      await this.audit.record(tx, actor, {
        action: 'earning.paid',
        entityType: 'earning',
        entityId: earning.id,
        eventId: event.id,
        details: { userId: earning.userId, paidAt: input.paidAt, note: input.note },
      });
      return this.entry(tx, event.id, earningId);
    });
  }

  // ---------------------------------------------------------------- tarifeler

  /** Geçerli tarifeler önce; kapananlar tarihçe olarak altta. */
  async listRates(event: EventContext) {
    const rows = await this.db
      .select({
        id: rateCards.id,
        role: rateCards.role,
        userId: rateCards.userId,
        userName: users.name,
        trainingId: rateCards.trainingId,
        trainingTitle: trainings.title,
        hourlyRateKurus: rateCards.hourlyRateKurus,
        createdAt: rateCards.createdAt,
        retiredAt: rateCards.retiredAt,
      })
      .from(rateCards)
      .leftJoin(users, eq(users.id, rateCards.userId))
      .leftJoin(trainings, eq(trainings.id, rateCards.trainingId))
      .where(eq(rateCards.eventId, event.id))
      .orderBy(sql`${rateCards.retiredAt} desc nulls first`, desc(rateCards.createdAt), desc(rateCards.id));
    return rows;
  }

  /**
   * Yeni tarife. Aynı kapsamdaki geçerli tarife silinmez, `retiredAt` alır; yenisi eklenir. Etkinlik satırı
   * kilitlenir: aynı anda gelen iki değişiklik aynı kapsamda iki geçerli tarife bırakamaz.
   */
  async createRate(actor: Actor, event: EventContext, input: RateInput) {
    return this.db.transaction(async (tx) => {
      await tx.select({ id: events.id }).from(events).where(eq(events.id, event.id)).for('no key update');
      if (input.trainingId) await loadTraining(tx, event.id, input.trainingId);
      if (input.userId) {
        const [role] = await tx
          .select({ id: eventRoles.id })
          .from(eventRoles)
          .where(
            and(
              eq(eventRoles.eventId, event.id),
              eq(eventRoles.userId, input.userId),
              eq(eventRoles.role, input.role),
            ),
          );
        if (!role) throw invalidState('Bu kişinin etkinlikte bu rolü yok.');
      }
      const scope: SQL[] = [
        eq(rateCards.eventId, event.id),
        eq(rateCards.role, input.role),
        isNull(rateCards.retiredAt),
        input.userId ? eq(rateCards.userId, input.userId) : isNull(rateCards.userId),
        input.trainingId ? eq(rateCards.trainingId, input.trainingId) : isNull(rateCards.trainingId),
      ];
      const current = await tx
        .select()
        .from(rateCards)
        .where(and(...scope));
      if (current.some((card) => card.hourlyRateKurus === input.hourlyRateKurus)) {
        throw invalidState(
          `Bu kapsamda zaten ${formatKurus(input.hourlyRateKurus)} / saat tarifesi geçerli.`,
        );
      }
      if (current.length > 0) {
        await tx
          .update(rateCards)
          .set({ retiredAt: sql`clock_timestamp()` })
          .where(
            inArray(
              rateCards.id,
              current.map((card) => card.id),
            ),
          );
      }
      const [created] = await tx
        .insert(rateCards)
        .values({
          eventId: event.id,
          role: input.role,
          userId: input.userId,
          trainingId: input.trainingId,
          hourlyRateKurus: input.hourlyRateKurus,
          createdBy: actor.userId,
        })
        .returning();
      if (!created) throw new Error('Tarife kaydı dönmedi');
      await this.audit.record(tx, actor, {
        action: 'rate.created',
        entityType: 'rate_card',
        entityId: created.id,
        eventId: event.id,
        details: {
          role: input.role,
          userId: input.userId,
          trainingId: input.trainingId,
          hourlyRateKurus: input.hourlyRateKurus,
          retired: current.map((card) => ({ id: card.id, hourlyRateKurus: card.hourlyRateKurus })),
        },
      });
      return created;
    });
  }

  /** Tarifeyi yenisini koymadan kapatır (silmez). Sonraki onaylarda artık bu tarife aranmaz. */
  async retireRate(actor: Actor, event: EventContext, rateId: string) {
    await this.db.transaction(async (tx) => {
      await tx.select({ id: events.id }).from(events).where(eq(events.id, event.id)).for('no key update');
      const [retired] = await tx
        .update(rateCards)
        .set({ retiredAt: sql`clock_timestamp()` })
        .where(and(eq(rateCards.id, rateId), eq(rateCards.eventId, event.id), isNull(rateCards.retiredAt)))
        .returning({ id: rateCards.id });
      if (!retired) {
        const [existing] = await tx
          .select({ id: rateCards.id })
          .from(rateCards)
          .where(and(eq(rateCards.id, rateId), eq(rateCards.eventId, event.id)));
        if (!existing) throw notFound('Tarife');
        throw invalidState('Bu tarife zaten kapatılmış.');
      }
      await this.audit.record(tx, actor, {
        action: 'rate.retired',
        entityType: 'rate_card',
        entityId: rateId,
        eventId: event.id,
      });
    });
  }

  // ---------------------------------------------------------------- defter

  /**
   * Tek kaynak: bütün tutar ve toplamlar buradan çıkar. Satır + düzeltmeleri; tutar onaylı tutar + fark toplamı.
   */
  private async ledger(
    db: DbOrTx,
    eventId: string,
    filter: { userId?: string; earningId?: string },
  ): Promise<LedgerEntry[]> {
    const rows = await db
      .select({
        earning: earnings,
        role: trainingStaff.role,
        trainingId: trainings.id,
        trainingTitle: trainings.title,
        trainingStartsAt: trainings.startsAt,
        userName: users.name,
      })
      .from(earnings)
      .innerJoin(trainingStaff, eq(trainingStaff.id, earnings.trainingStaffId))
      .innerJoin(trainings, eq(trainings.id, trainingStaff.trainingId))
      .innerJoin(users, eq(users.id, earnings.userId))
      .where(
        and(
          eq(earnings.eventId, eventId),
          filter.userId ? eq(earnings.userId, filter.userId) : undefined,
          filter.earningId ? eq(earnings.id, filter.earningId) : undefined,
        ),
      )
      .orderBy(asc(users.name), asc(trainings.startsAt), asc(earnings.id));
    const adjustments =
      rows.length === 0
        ? []
        : await db
            .select({
              id: earningAdjustments.id,
              earningId: earningAdjustments.earningId,
              previousMinutes: earningAdjustments.previousMinutes,
              newMinutes: earningAdjustments.newMinutes,
              deltaKurus: earningAdjustments.deltaKurus,
              reason: earningAdjustments.reason,
              createdBy: users.name,
              createdAt: earningAdjustments.createdAt,
            })
            .from(earningAdjustments)
            .innerJoin(users, eq(users.id, earningAdjustments.createdBy))
            .where(
              inArray(
                earningAdjustments.earningId,
                rows.map(({ earning }) => earning.id),
              ),
            )
            .orderBy(asc(earningAdjustments.createdAt), asc(earningAdjustments.id));

    return rows.map(({ earning, ...row }) => {
      const own = adjustments.filter((adjustment) => adjustment.earningId === earning.id);
      const adjustmentKurus = own.reduce((sum, adjustment) => sum + adjustment.deltaKurus, 0);
      return {
        id: earning.id,
        trainingId: row.trainingId,
        trainingTitle: row.trainingTitle,
        trainingStartsAt: row.trainingStartsAt,
        userId: earning.userId,
        userName: row.userName,
        role: row.role,
        plannedMinutes: earning.plannedMinutes,
        actualMinutes: earning.actualMinutes,
        approvedMinutes: earning.approvedMinutes,
        effectiveMinutes:
          earning.approvedMinutes === null ? null : (own.at(-1)?.newMinutes ?? earning.approvedMinutes),
        hourlyRateKurus: earning.hourlyRateKurus,
        amountKurus: earning.amountKurus,
        adjustmentKurus,
        totalKurus: earningTotalKurus({
          status: earning.status,
          amountKurus: earning.amountKurus,
          adjustmentKurus,
        }),
        status: earning.status,
        approvedAt: earning.approvedAt,
        paidAt: earning.paidAt,
        paymentNote: earning.paymentNote,
        adjustments: own.map((adjustment) => ({
          id: adjustment.id,
          previousMinutes: adjustment.previousMinutes,
          newMinutes: adjustment.newMinutes,
          deltaKurus: adjustment.deltaKurus,
          reason: adjustment.reason,
          createdBy: adjustment.createdBy,
          createdAt: adjustment.createdAt,
        })),
      };
    });
  }

  private async entry(db: DbOrTx, eventId: string, earningId: string): Promise<LedgerEntry> {
    const [entry] = await this.ledger(db, eventId, { earningId });
    if (!entry) throw notFound('Hakediş');
    return entry;
  }

  /** Hakediş satırını kilitler. Başka etkinliğin satırı bulunamaz. */
  private async lock(tx: DbOrTx, eventId: string, earningId: string) {
    const [row] = await tx
      .select()
      .from(earnings)
      .where(and(eq(earnings.id, earningId), eq(earnings.eventId, eventId)))
      .for('update');
    if (!row) throw notFound('Hakediş');
    return row;
  }

  private async targetOf(db: DbOrTx, trainingStaffId: string) {
    const [row] = await db
      .select({ trainingId: trainingStaff.trainingId, role: trainingStaff.role })
      .from(trainingStaff)
      .where(eq(trainingStaff.id, trainingStaffId));
    if (!row) throw notFound('Ekip üyesi');
    return row;
  }
}
