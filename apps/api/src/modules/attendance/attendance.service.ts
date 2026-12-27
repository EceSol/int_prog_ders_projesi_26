import {
  attendanceRate,
  attendanceRateFromCounts,
  type AttendanceSessionInput,
  belowThreshold,
  type ManualAttendanceInput,
  type ScanAttendanceInput,
} from '@gamejam/shared';
import { Inject, Injectable } from '@nestjs/common';
import { and, asc, count, eq, inArray, lte, ne, or, sql } from 'drizzle-orm';
import type { Actor, EventContext } from '../../common/access/access.js';
import { AuditService } from '../../common/audit/audit.service.js';
import { AppError, conflict, forbidden, invalidState, notFound } from '../../common/errors/app-error.js';
import { databaseNow } from '../../common/time.js';
import { ENV, type Env } from '../../config/env.js';
import { DB, type Db, type DbOrTx } from '../../db/client.js';
import {
  attendanceChanges,
  attendanceRecords,
  attendanceSessions,
  events,
  eventSettings,
  participants,
  trainings,
  users,
} from '../../db/schema/index.js';
import {
  assertCanManage,
  findActiveParticipant,
  isOrganizer,
  isTeamMember,
  loadTraining,
} from '../training/training-access.js';
import { QrTokenService } from './qr-token.service.js';

const INVALID_QR = 'Bu QR kodu geçerli değil. Ekrandaki QR kodunu yeniden okut.';
const finishedAttendance = (now: Date) =>
  and(ne(trainings.status, 'cancelled'), lte(attendanceSessions.endsAt, now));
const emptyCounts = () => ({ present: 0, late: 0, excused: 0, absent: 0, missing: 0 });

/**
 * Yoklama (yönerge §08). Oturumlar eğitime bağlıdır. İki yol var ve ikisi aynı tabloya yazar:
 * - QR: eğitmen ekranında kısa aralıkla değişen imzalı jeton; katılımcı okutur. Tüm süre kararları veritabanı saatiyledir.
 * - Elle: organizatör ya da eğitimin ekibi işaretler; var olan kaydı değiştirmek gerekçe ister ve geçmişe yazılır.
 * Kişi başına oturumda tek kayıt vardır (UNIQUE); iki okutma aynı anda gelse de biri kazanır, ötekisi açık hata alır.
 */
@Injectable()
export class AttendanceService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(ENV) private readonly env: Env,
    private readonly audit: AuditService,
    private readonly qr: QrTokenService,
  ) {}

  // ---------------------------------------------------------------- oturumlar

  async createSession(actor: Actor, event: EventContext, trainingId: string, input: AttendanceSessionInput) {
    const training = await loadTraining(this.db, event.id, trainingId);
    await assertCanManage(this.db, actor, event, trainingId);
    if (training.status === 'cancelled') throw invalidState('İptal edilen eğitime oturum eklenemez.');
    return this.db.transaction(async (tx) => {
      const [session] = await tx
        .insert(attendanceSessions)
        .values({ eventId: event.id, trainingId, ...input })
        .returning();
      if (!session) throw new Error('Oturum kaydı dönmedi');
      await this.audit.record(tx, actor, {
        action: 'attendance_session.created',
        entityType: 'attendance_session',
        entityId: session.id,
        eventId: event.id,
        details: { trainingId, title: session.title },
      });
      return session;
    });
  }

  /**
   * Eğitimin oturumları. Yönetenlere durum sayıları, katılımcıya kendi kaydı gösterilir.
   */
  async listSessions(actor: Actor, event: EventContext, trainingId: string) {
    await loadTraining(this.db, event.id, trainingId);
    const now = await databaseNow(this.db);
    const sessions = await this.db
      .select()
      .from(attendanceSessions)
      .where(and(eq(attendanceSessions.trainingId, trainingId), eq(attendanceSessions.eventId, event.id)))
      .orderBy(asc(attendanceSessions.startsAt), asc(attendanceSessions.id));
    const manager = isOrganizer(actor, event) || (await isTeamMember(this.db, trainingId, actor.userId));
    const participant = manager ? undefined : await findActiveParticipant(this.db, event.id, actor.userId);
    const ids = sessions.map((session) => session.id);
    const records =
      ids.length === 0 || (!manager && !participant)
        ? []
        : await this.db
            .select({
              sessionId: attendanceRecords.sessionId,
              participantId: attendanceRecords.participantId,
              status: attendanceRecords.status,
              method: attendanceRecords.method,
              recordedAt: attendanceRecords.recordedAt,
            })
            .from(attendanceRecords)
            .where(
              and(
                inArray(attendanceRecords.sessionId, ids),
                manager ? undefined : eq(attendanceRecords.participantId, participant!.id),
              ),
            );
    return sessions.map((session) => {
      const own = records.filter((record) => record.sessionId === session.id);
      const qrOpen = session.qrOpenUntil !== null && session.qrOpenUntil > now;
      const base = {
        id: session.id,
        title: session.title,
        startsAt: session.startsAt,
        endsAt: session.endsAt,
        lateAfterMinutes: session.lateAfterMinutes,
        qrRotationSeconds: session.qrRotationSeconds,
        qrOpen,
      };
      if (manager) {
        const count = (status: string) => own.filter((record) => record.status === status).length;
        return {
          ...base,
          qrOpenUntil: qrOpen ? session.qrOpenUntil : null,
          counts: {
            present: count('present'),
            late: count('late'),
            excused: count('excused'),
            absent: count('absent'),
          },
        };
      }
      const mine = own[0];
      return {
        ...base,
        myRecord: mine ? { status: mine.status, method: mine.method, recordedAt: mine.recordedAt } : null,
      };
    });
  }

  /** Oturumun künyesi: etkinliğin aktif katılımcıları, her birinin kaydı ve değişiklik geçmişi. */
  async sessionDetail(actor: Actor, event: EventContext, sessionId: string) {
    const { session, training } = await this.loadSession(this.db, event.id, sessionId);
    await assertCanManage(this.db, actor, event, training.id);
    const roster = await this.db
      .select({
        participantId: participants.id,
        name: users.name,
        email: users.email,
        participantStatus: participants.status,
        recordId: attendanceRecords.id,
        status: attendanceRecords.status,
        method: attendanceRecords.method,
        note: attendanceRecords.note,
        recordedAt: attendanceRecords.recordedAt,
      })
      .from(participants)
      .innerJoin(users, eq(users.id, participants.userId))
      .leftJoin(
        attendanceRecords,
        and(eq(attendanceRecords.participantId, participants.id), eq(attendanceRecords.sessionId, sessionId)),
      )
      .where(
        and(
          eq(participants.eventId, event.id),
          or(eq(participants.status, 'active'), sql`${attendanceRecords.id} is not null`),
        ),
      )
      .orderBy(asc(users.name), asc(participants.id));
    const recordIds = roster.flatMap((row) => row.recordId ?? []);
    const changes =
      recordIds.length === 0
        ? []
        : await this.db
            .select({
              recordId: attendanceChanges.recordId,
              fromStatus: attendanceChanges.fromStatus,
              toStatus: attendanceChanges.toStatus,
              reason: attendanceChanges.reason,
              changedBy: users.name,
              createdAt: attendanceChanges.createdAt,
            })
            .from(attendanceChanges)
            .innerJoin(users, eq(users.id, attendanceChanges.changedBy))
            .where(inArray(attendanceChanges.recordId, recordIds))
            .orderBy(asc(attendanceChanges.createdAt));
    return {
      session: {
        id: session.id,
        trainingId: training.id,
        trainingTitle: training.title,
        title: session.title,
        startsAt: session.startsAt,
        endsAt: session.endsAt,
        lateAfterMinutes: session.lateAfterMinutes,
      },
      roster: roster.map(({ recordId, status, method, note, recordedAt, ...person }) => ({
        ...person,
        record: recordId ? { status: status!, method: method!, note: note!, recordedAt: recordedAt! } : null,
        changes: changes
          .filter((change) => change.recordId === recordId)
          .map((change) => ({
            fromStatus: change.fromStatus,
            toStatus: change.toStatus,
            reason: change.reason,
            changedBy: change.changedBy,
            createdAt: change.createdAt,
          })),
      })),
    };
  }

  // ---------------------------------------------------------------- QR

  /** QR'ı verilen dakika kadar açar. Açık süre bitince hiçbir jeton kabul edilmez. */
  async openQr(actor: Actor, event: EventContext, sessionId: string, minutes: number) {
    return this.db.transaction(async (tx) => {
      const { training } = await this.loadSession(tx, event.id, sessionId, true);
      await assertCanManage(tx, actor, event, training.id);
      if (training.status === 'cancelled') throw invalidState('İptal edilen eğitimde yoklama açılamaz.');
      const [row] = await tx
        .update(attendanceSessions)
        .set({ qrOpenUntil: sql`clock_timestamp() + make_interval(mins => ${minutes})` })
        .where(eq(attendanceSessions.id, sessionId))
        .returning({ openUntil: attendanceSessions.qrOpenUntil });
      await this.audit.record(tx, actor, {
        action: 'attendance.qr_opened',
        entityType: 'attendance_session',
        entityId: sessionId,
        eventId: event.id,
        details: { minutes },
      });
      return { openUntil: row!.openUntil };
    });
  }

  async closeQr(actor: Actor, event: EventContext, sessionId: string) {
    await this.db.transaction(async (tx) => {
      const { training } = await this.loadSession(tx, event.id, sessionId, true);
      await assertCanManage(tx, actor, event, training.id);
      await tx
        .update(attendanceSessions)
        .set({ qrOpenUntil: sql`clock_timestamp()` })
        .where(eq(attendanceSessions.id, sessionId));
      await this.audit.record(tx, actor, {
        action: 'attendance.qr_closed',
        entityType: 'attendance_session',
        entityId: sessionId,
        eventId: event.id,
      });
    });
  }

  /** Ekranda gösterilecek geçerli jeton. Ekran, `rotatesAt` anında yenisini ister. */
  async currentQr(actor: Actor, event: EventContext, sessionId: string) {
    const { session, training } = await this.loadSession(this.db, event.id, sessionId);
    await assertCanManage(this.db, actor, event, training.id);
    const now = await databaseNow(this.db);
    if (!session.qrOpenUntil || session.qrOpenUntil <= now) {
      throw invalidState('Yoklama kapalı. Önce "QR\'ı aç" de.');
    }
    const window = this.qr.windowOf(now.getTime(), session.qrRotationSeconds);
    const token = this.qr.issue(event.id, session.id, window);
    return {
      token,
      url: `${this.env.APP_URL}/yoklama#${token}`,
      /** Bu an gelince yeni jeton istenir. İstemci saati değil sunucu saati esas alınır (`now`). */
      rotatesAt: new Date((window + 1) * session.qrRotationSeconds * 1000),
      rotationSeconds: session.qrRotationSeconds,
      openUntil: session.qrOpenUntil,
      now,
    };
  }

  /**
   * Katılımcı QR'ı okutur. Kabul koşulları (hepsi veritabanı saatiyle): imza doğru, oturum o etkinliğin, QR açık,
   * jeton şimdiki ya da bir önceki pencerenin, kişi etkinliğin aktif katılımcısı. Oturum satırı FOR SHARE ile okunur:
   * eğitmen QR'ı kapatırsa kapatma, süren okutmaların bitmesini bekler ve kapanıştan sonra hiçbir okutma kabul edilmez.
   */
  async scan(actor: Actor, input: ScanAttendanceInput) {
    const parsed = this.qr.parse(input.token);
    if (!parsed || !this.qr.verify(parsed)) throw new AppError('TOKEN_INVALID', INVALID_QR);

    return this.db.transaction(async (tx) => {
      const [row] = await tx
        .select({ session: attendanceSessions, training: trainings, eventStatus: events.status })
        .from(attendanceSessions)
        .innerJoin(trainings, eq(trainings.id, attendanceSessions.trainingId))
        .innerJoin(events, eq(events.id, attendanceSessions.eventId))
        .where(
          and(eq(attendanceSessions.id, parsed.sessionId), eq(attendanceSessions.eventId, parsed.eventId)),
        )
        .for('share', { of: attendanceSessions });
      if (!row) throw new AppError('TOKEN_INVALID', INVALID_QR);
      const { session, training } = row;
      const now = await databaseNow(tx); // Saat, kilit alındıktan sonra okunur.

      if (row.eventStatus === 'archived') throw invalidState('Etkinlik arşivde; yoklama alınamaz.');
      if (training.status === 'cancelled') throw invalidState('Bu eğitim iptal edildi; yoklama alınamaz.');
      if (!session.qrOpenUntil || session.qrOpenUntil <= now) {
        throw invalidState('Yoklama şu an açık değil. Eğitmenden QR kodunu açmasını iste.');
      }
      const current = this.qr.windowOf(now.getTime(), session.qrRotationSeconds);
      if (parsed.window > current || parsed.window < current - 1) {
        throw new AppError('DEADLINE_PASSED', 'Bu QR kodunun süresi doldu. Ekrandaki yeni QR kodunu okut.');
      }
      const participant = await findActiveParticipant(tx, parsed.eventId, actor.userId);
      if (!participant) {
        throw new AppError('FORBIDDEN', 'Bu etkinliğin katılımcısı değilsin; yoklama verilemez.');
      }

      // Başlangıçtan sonra "geç kalma payı" geçtiyse geç sayılır; payın tam sonunda hâlâ zamanındadır.
      const lateFrom = session.startsAt.getTime() + session.lateAfterMinutes * 60_000;
      const status = now.getTime() > lateFrom ? 'late' : 'present';
      const [record] = await tx
        .insert(attendanceRecords)
        .values({
          eventId: parsed.eventId,
          sessionId: session.id,
          participantId: participant.id,
          status,
          method: 'qr',
          recordedBy: actor.userId,
        })
        .onConflictDoNothing()
        .returning({ id: attendanceRecords.id, recordedAt: attendanceRecords.recordedAt });
      if (!record) throw conflict('Bu oturum için yoklaman zaten alınmış.');
      return {
        status,
        sessionTitle: session.title,
        trainingTitle: training.title,
        recordedAt: record.recordedAt,
      };
    });
  }

  // ---------------------------------------------------------------- elle yoklama

  async mark(actor: Actor, event: EventContext, sessionId: string, input: ManualAttendanceInput) {
    return this.db.transaction(async (tx) => {
      const { training } = await this.loadSession(tx, event.id, sessionId);
      await assertCanManage(tx, actor, event, training.id);
      if (training.status === 'cancelled') throw invalidState('İptal edilen eğitimde yoklama alınamaz.');
      const [participant] = await tx
        .select()
        .from(participants)
        .where(and(eq(participants.id, input.participantId), eq(participants.eventId, event.id)));
      if (!participant) throw notFound('Katılımcı');

      if (participant.status === 'active') {
        const [created] = await tx
          .insert(attendanceRecords)
          .values({
            eventId: event.id,
            sessionId,
            participantId: participant.id,
            status: input.status,
            method: 'manual',
            note: input.reason ?? '',
            recordedBy: actor.userId,
          })
          .onConflictDoNothing()
          .returning({ id: attendanceRecords.id });
        if (created) {
          await this.audit.record(tx, actor, {
            action: 'attendance.marked',
            entityType: 'attendance_record',
            entityId: created.id,
            eventId: event.id,
            reason: input.reason,
            details: { sessionId, participantId: participant.id, status: input.status },
          });
          return { id: created.id, status: input.status, changed: false };
        }
      }

      // Kayıt var: değiştirmek gerekçe ister ve geçmişe yazılır. Satır kilitlenir; aynı anda iki değişiklik sıraya girer.
      const [existing] = await tx
        .select()
        .from(attendanceRecords)
        .where(
          and(
            eq(attendanceRecords.sessionId, sessionId),
            eq(attendanceRecords.participantId, participant.id),
          ),
        )
        .for('update');
      if (!existing) throw invalidState('Bu kişi artık etkinliğin aktif katılımcısı değil.');
      if (!input.reason) {
        throw new AppError('VALIDATION_FAILED', 'Var olan yoklamayı değiştirmek için gerekçe yazmalısın.', {
          reason: ['Gerekçe yaz (en az 5 karakter)'],
        });
      }
      if (existing.status === input.status) throw invalidState('Yoklama zaten bu durumda.');
      await tx
        .update(attendanceRecords)
        .set({ status: input.status, note: input.reason })
        .where(eq(attendanceRecords.id, existing.id));
      await tx.insert(attendanceChanges).values({
        eventId: event.id,
        recordId: existing.id,
        fromStatus: existing.status,
        toStatus: input.status,
        reason: input.reason,
        changedBy: actor.userId,
        createdAt: sql`clock_timestamp()`,
      });
      await this.audit.record(tx, actor, {
        action: 'attendance.changed',
        entityType: 'attendance_record',
        entityId: existing.id,
        eventId: event.id,
        reason: input.reason,
        details: { sessionId, participantId: participant.id, from: existing.status, to: input.status },
      });
      return { id: existing.id, status: input.status, changed: true };
    });
  }

  // ---------------------------------------------------------------- devam oranı

  /** Raporlar için aktif katılımcıların devam özeti. Kişisel alanlar sorgudan dönmez. */
  async statistics(db: DbOrTx, eventIds: string[], now: Date) {
    const finished = db.$with('finished_attendance').as(
      db
        .select({ id: attendanceSessions.id, eventId: attendanceSessions.eventId })
        .from(attendanceSessions)
        .innerJoin(trainings, eq(trainings.id, attendanceSessions.trainingId))
        .where(and(inArray(attendanceSessions.eventId, eventIds), finishedAttendance(now))),
    );
    const sessions = db.$with('finished_counts').as(
      db
        .select({ eventId: finished.eventId, total: count().as('session_count') })
        .from(finished)
        .groupBy(finished.eventId),
    );
    const countStatus = (status: typeof attendanceRecords.$inferSelect.status) =>
      sql<number>`count(*) filter (where ${attendanceRecords.status} = ${status})::int`.as(status);
    const records = db.$with('attendance_counts').as(
      db
        .select({
          participantId: attendanceRecords.participantId,
          present: countStatus('present'),
          late: countStatus('late'),
          excused: countStatus('excused'),
          absent: countStatus('absent'),
        })
        .from(attendanceRecords)
        .innerJoin(finished, eq(finished.id, attendanceRecords.sessionId))
        .groupBy(attendanceRecords.participantId),
    );
    const rows = await db
      .with(finished, sessions, records)
      .select({
        eventId: participants.eventId,
        threshold: eventSettings.attendanceThreshold,
        lateCountsAsPercent: eventSettings.lateCountsAsPercent,
        excusedLeavesDenominator: eventSettings.excusedLeavesDenominator,
        sessions: sessions.total,
        present: records.present,
        late: records.late,
        excused: records.excused,
        absent: records.absent,
      })
      .from(participants)
      .innerJoin(eventSettings, eq(eventSettings.eventId, participants.eventId))
      .leftJoin(sessions, eq(sessions.eventId, participants.eventId))
      .leftJoin(records, eq(records.participantId, participants.id))
      .where(and(inArray(participants.eventId, eventIds), eq(participants.status, 'active')));

    const totals = new Map<
      string,
      {
        counts: ReturnType<typeof emptyCounts>;
        rules: (typeof rows)[number];
        below: number;
        participants: number;
      }
    >();
    for (const row of rows) {
      const present = row.present ?? 0;
      const late = row.late ?? 0;
      const excused = row.excused ?? 0;
      const absent = row.absent ?? 0;
      const counts = {
        present,
        late,
        excused,
        absent,
        missing: (row.sessions ?? 0) - present - late - excused - absent,
      };
      const total = totals.get(row.eventId) ?? {
        counts: emptyCounts(),
        rules: row,
        below: 0,
        participants: 0,
      };
      total.participants++;
      if (belowThreshold(attendanceRateFromCounts(counts, row).rate, row.threshold)) total.below++;
      total.counts.present += counts.present;
      total.counts.late += counts.late;
      total.counts.excused += counts.excused;
      total.counts.absent += counts.absent;
      total.counts.missing += counts.missing;
      totals.set(row.eventId, total);
    }
    return new Map(
      [...totals].map(([id, total]) => [
        id,
        {
          rate: attendanceRateFromCounts(total.counts, total.rules).rate,
          below: total.below,
          participants: total.participants,
        },
      ]),
    );
  }

  /**
   * Organizatör: bütün aktif katılımcıların oranı. Eşiğin altındakiler `below` ile işaretlenir. `at` verilirse
   * yalnızca o ana kadar bitmiş oturumlar sayılır.
   */
  async summary(event: Pick<EventContext, 'id'>, db: DbOrTx = this.db, at?: Date) {
    const rules = await this.rules(db, event.id);
    const finished = await this.finishedSessions(db, event.id, at);
    const people = await db
      .select({ participantId: participants.id, name: users.name, email: users.email })
      .from(participants)
      .innerJoin(users, eq(users.id, participants.userId))
      .where(and(eq(participants.eventId, event.id), eq(participants.status, 'active')))
      .orderBy(asc(users.name), asc(participants.id));
    const records = await this.recordsOf(
      db,
      finished.map((session) => session.id),
    );
    const items = people.map((person) => {
      const result = attendanceRate({
        sessions: finished.map((session) => records.get(`${person.participantId}:${session.id}`) ?? null),
        lateCountsAsPercent: rules.lateCountsAsPercent,
        excusedLeavesDenominator: rules.excusedLeavesDenominator,
      });
      return { ...person, ...result, below: belowThreshold(result.rate, rules.attendanceThreshold) };
    });
    items.sort(
      (a, b) =>
        Number(b.below) - Number(a.below) ||
        (a.rate ?? Number.POSITIVE_INFINITY) - (b.rate ?? Number.POSITIVE_INFINITY) ||
        a.name.localeCompare(b.name, 'tr'),
    );
    return {
      threshold: rules.attendanceThreshold,
      lateCountsAsPercent: rules.lateCountsAsPercent,
      excusedLeavesDenominator: rules.excusedLeavesDenominator,
      finishedSessions: finished.length,
      belowCount: items.filter((item) => item.below).length,
      items,
    };
  }

  /** Katılımcı: kendi oranı, eşik ve oturum oturum durumu. */
  async mine(actor: Actor, event: EventContext) {
    const participant = await findActiveParticipant(this.db, event.id, actor.userId);
    if (!participant) throw forbidden();
    const rules = await this.rules(this.db, event.id);
    const finished = await this.finishedSessions(this.db, event.id);
    const records = await this.recordsOf(
      this.db,
      finished.map((session) => session.id),
    );
    const sessions = finished.map((session) => ({
      id: session.id,
      title: session.title,
      trainingTitle: session.trainingTitle,
      startsAt: session.startsAt,
      status: records.get(`${participant.id}:${session.id}`) ?? null,
    }));
    const result = attendanceRate({
      sessions: sessions.map((session) => session.status),
      lateCountsAsPercent: rules.lateCountsAsPercent,
      excusedLeavesDenominator: rules.excusedLeavesDenominator,
    });
    return {
      threshold: rules.attendanceThreshold,
      lateCountsAsPercent: rules.lateCountsAsPercent,
      excusedLeavesDenominator: rules.excusedLeavesDenominator,
      ...result,
      below: belowThreshold(result.rate, rules.attendanceThreshold),
      sessions,
    };
  }

  // ---------------------------------------------------------------- yardımcılar

  private async loadSession(db: DbOrTx, eventId: string, sessionId: string, lock = false) {
    const query = db
      .select({ session: attendanceSessions, training: trainings })
      .from(attendanceSessions)
      .innerJoin(trainings, eq(trainings.id, attendanceSessions.trainingId))
      .where(and(eq(attendanceSessions.id, sessionId), eq(attendanceSessions.eventId, eventId)));
    const [row] = lock ? await query.for('no key update', { of: attendanceSessions }) : await query;
    if (!row) throw notFound('Oturum');
    return row;
  }

  private async rules(db: DbOrTx, eventId: string) {
    const [row] = await db
      .select({
        attendanceThreshold: eventSettings.attendanceThreshold,
        lateCountsAsPercent: eventSettings.lateCountsAsPercent,
        excusedLeavesDenominator: eventSettings.excusedLeavesDenominator,
      })
      .from(eventSettings)
      .where(eq(eventSettings.eventId, eventId));
    if (!row) throw notFound('Etkinlik');
    return row;
  }

  /** Bitmiş oturumlar (iptal edilen eğitimlerinki sayılmaz). "Bitmiş" veritabanı saatine göredir. */
  private async finishedSessions(db: DbOrTx, eventId: string, at?: Date) {
    const now = at ?? (await databaseNow(db));
    return db
      .select({
        id: attendanceSessions.id,
        title: attendanceSessions.title,
        startsAt: attendanceSessions.startsAt,
        trainingTitle: trainings.title,
      })
      .from(attendanceSessions)
      .innerJoin(trainings, eq(trainings.id, attendanceSessions.trainingId))
      .where(and(eq(attendanceSessions.eventId, eventId), finishedAttendance(now)))
      .orderBy(asc(attendanceSessions.startsAt), asc(attendanceSessions.id));
  }

  private async recordsOf(db: DbOrTx, sessionIds: string[]) {
    const map = new Map<string, 'present' | 'late' | 'excused' | 'absent'>();
    if (sessionIds.length === 0) return map;
    const rows = await db
      .select({
        participantId: attendanceRecords.participantId,
        sessionId: attendanceRecords.sessionId,
        status: attendanceRecords.status,
      })
      .from(attendanceRecords)
      .where(inArray(attendanceRecords.sessionId, sessionIds));
    for (const row of rows) map.set(`${row.participantId}:${row.sessionId}`, row.status);
    return map;
  }
}
