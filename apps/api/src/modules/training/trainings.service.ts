import { EVENT_ROLE_LABELS, type AssignStaffInput, type TrainingInput } from '@gamejam/shared';
import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, inArray, or, sql } from 'drizzle-orm';
import type { Actor, EventContext } from '../../common/access/access.js';
import { AuditService } from '../../common/audit/audit.service.js';
import { conflict, invalidState, notFound } from '../../common/errors/app-error.js';
import { databaseNow, formatIstanbul } from '../../common/time.js';
import { ENV, type Env } from '../../config/env.js';
import { DB, type Db, type DbOrTx, type Tx } from '../../db/client.js';
import {
  earnings,
  eventRoles,
  events,
  participants,
  trainings,
  trainingStaff,
  users,
} from '../../db/schema/index.js';
import { MailService } from '../mail/mail.service.js';
import { isOrganizer, loadTraining, type TrainingRow } from './training-access.js';

const minutesBetween = (from: Date, to: Date) => Math.round((to.getTime() - from.getTime()) / 60_000);
const whenText = (training: Pick<TrainingRow, 'startsAt' | 'endsAt'>) =>
  `${formatIstanbul(training.startsAt)} – ${formatIstanbul(training.endsAt)}`;

/**
 * Eğitim kampı: eğitimler, ekip ataması ve program değişikliği bildirimi (yönerge §06).
 * Kilit sırası hep aynı: etkinlik → eğitim → hakediş/oturum → kayıt. Eğitim satırı FOR NO KEY UPDATE ile
 * kilitlenir; böylece yabancı anahtarla ona bağlanan kayıtlar (ekip, oturum) beklemez.
 */
@Injectable()
export class TrainingsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(ENV) private readonly env: Env,
    private readonly audit: AuditService,
    private readonly mail: MailService,
  ) {}

  /** Takvim için bütün eğitimler (ekipleriyle). Günlere göre gruplama arayüzde yapılır. */
  async list(actor: Actor, event: EventContext) {
    const rows = await this.db
      .select()
      .from(trainings)
      .where(eq(trainings.eventId, event.id))
      .orderBy(asc(trainings.startsAt), asc(trainings.id));
    const staff = await this.staffOf(this.db, event.id);
    return rows.map((row) => this.present(row, staff, actor, event));
  }

  async get(actor: Actor, event: EventContext, trainingId: string) {
    const row = await loadTraining(this.db, event.id, trainingId);
    const staff = await this.staffOf(this.db, event.id, trainingId);
    return this.present(row, staff, actor, event);
  }

  async create(actor: Actor, event: EventContext, input: TrainingInput) {
    return this.db.transaction(async (tx) => {
      const [row] = await tx
        .insert(trainings)
        .values({ eventId: event.id, ...input })
        .returning();
      if (!row) throw new Error('Eğitim kaydı dönmedi');
      await this.audit.record(tx, actor, {
        action: 'training.created',
        entityType: 'training',
        entityId: row.id,
        eventId: event.id,
        details: { title: row.title },
      });
      return this.present(row, [], actor, event);
    });
  }

  /**
   * Bilgileri günceller. Saat ya da konum değişirse katılımcılara ve eğitimin ekibine e-posta gider;
   * süre değişirse henüz onaylanmamış hakedişlerin planlanan süresi de yeni süreye çekilir.
   */
  async update(actor: Actor, event: EventContext, trainingId: string, input: TrainingInput) {
    return this.db.transaction(async (tx) => {
      const before = await loadTraining(tx, event.id, trainingId, 'no key update');
      if (before.status !== 'planned') {
        throw invalidState('Tamamlanan ya da iptal edilen eğitim değiştirilemez.');
      }
      const [after] = await tx
        .update(trainings)
        .set({ ...input })
        .where(eq(trainings.id, before.id))
        .returning();
      if (!after) throw new Error('Eğitim kaydı dönmedi');

      const timeChanged =
        before.startsAt.getTime() !== after.startsAt.getTime() ||
        before.endsAt.getTime() !== after.endsAt.getTime();
      const locationChanged = before.location !== after.location;
      if (minutesBetween(before.startsAt, before.endsAt) !== minutesBetween(after.startsAt, after.endsAt)) {
        await this.refreshPlannedMinutes(tx, after);
      }
      await this.audit.record(tx, actor, {
        action: 'training.updated',
        entityType: 'training',
        entityId: after.id,
        eventId: event.id,
        details: {
          before: pick(before),
          after: pick(after),
        },
      });
      if (timeChanged || locationChanged) {
        const lines: string[] = [];
        if (timeChanged) lines.push(`Zaman değişti. Eski: ${whenText(before)}.`);
        if (locationChanged) lines.push(`Yer değişti. Eski: ${before.location || 'belirtilmemişti'}.`);
        await this.notify(tx, after, lines.join('\n'));
      }
      return this.present(after, await this.staffOf(tx, event.id, after.id), actor, event);
    });
  }

  async cancel(actor: Actor, event: EventContext, trainingId: string, reason: string) {
    return this.db.transaction(async (tx) => {
      const before = await loadTraining(tx, event.id, trainingId, 'no key update');
      if (before.status !== 'planned') throw invalidState('Yalnızca planlanmış eğitim iptal edilebilir.');
      const [after] = await tx
        .update(trainings)
        .set({ status: 'cancelled' })
        .where(eq(trainings.id, before.id))
        .returning();
      if (!after) throw new Error('Eğitim kaydı dönmedi');
      await this.audit.record(tx, actor, {
        action: 'training.cancelled',
        entityType: 'training',
        entityId: after.id,
        eventId: event.id,
        reason,
      });
      await this.notify(tx, after, `Bu eğitim iptal edildi. Gerekçe: ${reason}`);
      return this.present(after, await this.staffOf(tx, event.id, after.id), actor, event);
    });
  }

  /** Eğitim yapıldı olarak işaretlenir; değerlendirme ve devam hesabı bundan sonra işler. */
  async complete(actor: Actor, event: EventContext, trainingId: string) {
    return this.db.transaction(async (tx) => {
      const before = await loadTraining(tx, event.id, trainingId, 'no key update');
      if (before.status !== 'planned') throw invalidState('Yalnızca planlanmış eğitim tamamlanabilir.');
      if (before.startsAt > (await databaseNow(tx))) {
        throw invalidState('Henüz başlamamış eğitim tamamlanamaz.');
      }
      const [after] = await tx
        .update(trainings)
        .set({ status: 'completed' })
        .where(eq(trainings.id, before.id))
        .returning();
      if (!after) throw new Error('Eğitim kaydı dönmedi');
      await this.audit.record(tx, actor, {
        action: 'training.completed',
        entityType: 'training',
        entityId: after.id,
        eventId: event.id,
      });
      return this.present(after, await this.staffOf(tx, event.id, after.id), actor, event);
    });
  }

  // ---------------------------------------------------------------- ekip

  /** Kişi, etkinlikte aynı adlı role (eğitmen / yardımcı) sahip olmalı. Atamayla hakediş satırı da açılır. */
  async assignStaff(actor: Actor, event: EventContext, trainingId: string, input: AssignStaffInput) {
    return this.db.transaction(async (tx) => {
      const training = await loadTraining(tx, event.id, trainingId, 'no key update');
      if (training.status === 'cancelled') throw invalidState('İptal edilen eğitime ekip atanamaz.');
      const [role] = await tx
        .select({ status: users.status })
        .from(eventRoles)
        .innerJoin(users, eq(users.id, eventRoles.userId))
        .where(
          and(
            eq(eventRoles.eventId, event.id),
            eq(eventRoles.userId, input.userId),
            eq(eventRoles.role, input.role),
          ),
        );
      if (!role) {
        throw invalidState(
          `Bu kişinin etkinlikte "${EVENT_ROLE_LABELS[input.role]}" rolü yok. Önce Ekip bölümünden rol ver.`,
        );
      }
      if (role.status === 'disabled') throw invalidState('Bu hesap pasif.');
      const [staff] = await tx
        .insert(trainingStaff)
        .values({ eventId: event.id, trainingId, userId: input.userId, role: input.role })
        .onConflictDoNothing()
        .returning();
      if (!staff) throw conflict('Bu kişi bu eğitimin ekibinde zaten var.');
      await tx.insert(earnings).values({
        eventId: event.id,
        trainingStaffId: staff.id,
        userId: input.userId,
        plannedMinutes: minutesBetween(training.startsAt, training.endsAt),
      });
      await this.audit.record(tx, actor, {
        action: 'training_staff.assigned',
        entityType: 'training',
        entityId: trainingId,
        eventId: event.id,
        details: { userId: input.userId, role: input.role },
      });
      return staff;
    });
  }

  /** Hakedişi işlenmeye başlamış (süre girilmiş ya da onaylanmış) kişi çıkarılamaz: kayıt silinmez. */
  async removeStaff(actor: Actor, event: EventContext, trainingId: string, staffId: string) {
    await this.db.transaction(async (tx) => {
      await loadTraining(tx, event.id, trainingId, 'no key update');
      const [staff] = await tx
        .select()
        .from(trainingStaff)
        .where(and(eq(trainingStaff.id, staffId), eq(trainingStaff.trainingId, trainingId)));
      if (!staff) throw notFound('Ekip üyesi');
      const [earning] = await tx
        .select()
        .from(earnings)
        .where(eq(earnings.trainingStaffId, staff.id))
        .for('update');
      if (earning && (earning.status !== 'pending' || earning.actualMinutes !== null)) {
        throw invalidState('Hakedişi işlenmiş kişi ekipten çıkarılamaz.');
      }
      if (earning) await tx.delete(earnings).where(eq(earnings.id, earning.id));
      await tx.delete(trainingStaff).where(eq(trainingStaff.id, staff.id));
      await this.audit.record(tx, actor, {
        action: 'training_staff.removed',
        entityType: 'training',
        entityId: trainingId,
        eventId: event.id,
        details: { userId: staff.userId, role: staff.role },
      });
    });
  }

  // ---------------------------------------------------------------- yardımcılar

  private async refreshPlannedMinutes(tx: Tx, training: TrainingRow) {
    await tx
      .update(earnings)
      .set({ plannedMinutes: minutesBetween(training.startsAt, training.endsAt) })
      .where(
        and(
          eq(earnings.status, 'pending'),
          inArray(
            earnings.trainingStaffId,
            tx
              .select({ id: trainingStaff.id })
              .from(trainingStaff)
              .where(eq(trainingStaff.trainingId, training.id)),
          ),
        ),
      );
  }

  /**
   * Program değişikliği e-postası: eğitimin ekibine ve etkinliğin aktif katılımcılarına. Anahtar değişikliğe
   * (güncelleme anına) ve kişiye bağlıdır; hem katılımcı hem ekip olan kişi tek e-posta alır, aynı değişiklik
   * yeniden işlense de ikinci e-posta oluşmaz.
   */
  private async notify(tx: Tx, training: TrainingRow, change: string) {
    const [event] = await tx
      .select({ name: events.name })
      .from(events)
      .where(eq(events.id, training.eventId));
    const recipients = await tx
      .select({ userId: users.id, email: users.email })
      .from(users)
      .where(
        and(
          sql`${users.status} <> 'disabled'`,
          or(
            inArray(
              users.id,
              tx
                .select({ id: participants.userId })
                .from(participants)
                .where(and(eq(participants.eventId, training.eventId), eq(participants.status, 'active'))),
            ),
            inArray(
              users.id,
              tx
                .select({ id: trainingStaff.userId })
                .from(trainingStaff)
                .where(eq(trainingStaff.trainingId, training.id)),
            ),
          ),
        ),
      );
    const stamp = training.updatedAt.getTime();
    for (const recipient of recipients) {
      await this.mail.enqueue(tx, {
        dedupeKey: `training-changed:${training.id}:${stamp}:${recipient.userId}`,
        template: 'training_changed',
        to: recipient,
        eventId: training.eventId,
        data: {
          eventName: event?.name ?? '',
          title: training.title,
          change,
          when: whenText(training),
          location: training.location || 'Belirtilmedi',
          url: `${this.env.APP_URL}/panel/${training.eventId}/egitimler/${training.id}`,
        },
      });
    }
  }

  private async staffOf(db: DbOrTx, eventId: string, trainingId?: string) {
    return db
      .select({
        id: trainingStaff.id,
        trainingId: trainingStaff.trainingId,
        userId: trainingStaff.userId,
        name: users.name,
        role: trainingStaff.role,
      })
      .from(trainingStaff)
      .innerJoin(users, eq(users.id, trainingStaff.userId))
      .where(
        and(
          eq(trainingStaff.eventId, eventId),
          trainingId ? eq(trainingStaff.trainingId, trainingId) : undefined,
        ),
      )
      .orderBy(asc(trainingStaff.role), asc(users.name));
  }

  private present(
    row: TrainingRow,
    staff: { id: string; trainingId: string; userId: string; name: string; role: string }[],
    actor: Actor,
    event: EventContext,
  ) {
    const team = staff.filter((member) => member.trainingId === row.id);
    const isTeam = team.some((member) => member.userId === actor.userId);
    return {
      id: row.id,
      title: row.title,
      description: row.description,
      location: row.location,
      startsAt: row.startsAt,
      endsAt: row.endsAt,
      status: row.status,
      staff: team.map(({ id, userId, name, role }) => ({ id, userId, name, role })),
      /** Bilgi ve materyal eklemek, yoklama almak: organizatör ya da bu eğitimin ekibi. */
      canManage: isOrganizer(actor, event) || isTeam,
    };
  }
}

const pick = (row: TrainingRow) => ({
  title: row.title,
  location: row.location,
  startsAt: row.startsAt,
  endsAt: row.endsAt,
});
