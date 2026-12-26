import {
  type Category,
  EVENT_STAGES,
  type EventSettingsValues,
  type UpdateQuotaInput,
  type UpdateSettingsInput,
  type UpdateStagesInput,
  settingsProblems,
} from '@gamejam/shared';
import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, sql } from 'drizzle-orm';
import type { Actor, EventContext } from '../../common/access/access.js';
import { AuditService } from '../../common/audit/audit.service.js';
import { AppError, invalidState, notFound } from '../../common/errors/app-error.js';
import { databaseNow, formatIstanbul } from '../../common/time.js';
import { DB, type Db } from '../../db/client.js';
import { categoryQuotas, eventSettings, events, eventStages, selectionLists } from '../../db/schema/index.js';
import { gameBuildLimit } from '../files/file-rules.js';
import { diffFields } from './changes.js';
import { lockEventForWrite } from './event-lock.js';

const MIB = 1024 * 1024;

type SettingsRow = typeof eventSettings.$inferSelect;

/** Ayar satırının API'deki hali: dosya kotaları megabayt olarak gösterilir ve girilir. */
function settingsView(row: SettingsRow): EventSettingsValues {
  return {
    allowedEmailDomains: row.allowedEmailDomains,
    evaluatorsPerApplication: row.evaluatorsPerApplication,
    scoreThreshold: row.scoreThreshold,
    scoreGapAlert: row.scoreGapAlert,
    priorityClassYears: row.priorityClassYears,
    priorityClassPoints: row.priorityClassPoints,
    previousRejectionPoints: row.previousRejectionPoints,
    tieBreakers: row.tieBreakers as EventSettingsValues['tieBreakers'],
    selectionResultsAt: row.selectionResultsAt,
    showWaitlistRank: row.showWaitlistRank,
    invitationHours: row.invitationHours,
    minResponseHours: row.minResponseHours,
    autoInviteWaitlist: row.autoInviteWaitlist,
    lastWaitlistInviteAt: row.lastWaitlistInviteAt,
    lastResponseAt: row.lastResponseAt,
    attendanceThreshold: row.attendanceThreshold,
    lateCountsAsPercent: row.lateCountsAsPercent,
    excusedLeavesDenominator: row.excusedLeavesDenominator,
    creativeInputDeadline: row.creativeInputDeadline,
    teamCount: row.teamCount,
    programmersPerTeam: row.programmersPerTeam,
    designersPerTeam: row.designersPerTeam,
    juryResultsAt: row.juryResultsAt,
    votingStartsAt: row.votingStartsAt,
    votingEndsAt: row.votingEndsAt,
    userStorageLimitMb: Math.round(row.userStorageLimitBytes / MIB),
    eventStorageLimitMb: Math.round(row.eventStorageLimitBytes / MIB),
    maxGameBuildMb: Math.round(gameBuildLimit(row.maxGameBuildBytes) / MIB),
  };
}

/** Gelen değişikliği veritabanı sütunlarına çevirir (megabayt → bayt). */
function settingsColumns(patch: UpdateSettingsInput) {
  const { userStorageLimitMb, eventStorageLimitMb, maxGameBuildMb, ...rest } = patch;
  return {
    ...rest,
    ...(userStorageLimitMb !== undefined && { userStorageLimitBytes: userStorageLimitMb * MIB }),
    ...(eventStorageLimitMb !== undefined && { eventStorageLimitBytes: eventStorageLimitMb * MIB }),
    ...(maxGameBuildMb !== undefined && { maxGameBuildBytes: maxGameBuildMb * MIB }),
  };
}

/** Etkinliğin takvimi, kontenjanı ve kuralları (Ayarlar bölümü). */
@Injectable()
export class EventScheduleService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly audit: AuditService,
  ) {}

  /** Ayarlar ekranının ihtiyaç duyduğu her şey tek istekte. */
  async overview(event: EventContext) {
    const [[row], stages, quotas, [settings], [finalList], now] = await Promise.all([
      this.db
        .select({
          id: events.id,
          slug: events.slug,
          name: events.name,
          year: events.year,
          description: events.description,
          location: events.location,
          contactEmail: events.contactEmail,
          rules: events.rules,
          status: events.status,
          publishedAt: events.publishedAt,
          archivedAt: events.archivedAt,
        })
        .from(events)
        .where(eq(events.id, event.id)),
      this.db
        .select({ stage: eventStages.stage, startsAt: eventStages.startsAt, endsAt: eventStages.endsAt })
        .from(eventStages)
        .where(eq(eventStages.eventId, event.id)),
      this.db
        .select({
          category: categoryQuotas.category,
          capacity: categoryQuotas.capacity,
          waitlistCapacity: categoryQuotas.waitlistCapacity,
          occupied: categoryQuotas.occupied,
        })
        .from(categoryQuotas)
        .where(eq(categoryQuotas.eventId, event.id))
        .orderBy(asc(categoryQuotas.category)),
      this.db.select().from(eventSettings).where(eq(eventSettings.eventId, event.id)),
      this.db
        .select({ id: selectionLists.id })
        .from(selectionLists)
        .where(and(eq(selectionLists.eventId, event.id), eq(selectionLists.status, 'final')))
        .limit(1),
      databaseNow(this.db),
    ]);
    if (!row || !settings) throw notFound('Etkinlik');
    return {
      event: row,
      stages: stages.sort((a, b) => EVENT_STAGES.indexOf(a.stage) - EVENT_STAGES.indexOf(b.stage)),
      quotas,
      settings: settingsView(settings),
      /** Seçim listesi kesinleştiyse başvuru tarihleri değiştirilemez. */
      selectionListFinal: Boolean(finalList),
      now,
    };
  }

  async updateStages(actor: Actor, event: EventContext, input: UpdateStagesInput) {
    await this.db.transaction(async (tx) => {
      // Önce etkinlik kilidi: eğitim başlangıcı ile son yanıt tarihi birbirine bağlı ve ikisi farklı satırda duruyor
      // (aşamalar, ayarlar). Aynı kilidi ayar güncellemesi de alır; böylece ikisi aynı anda gelse de her biri
      // ötekinin yazdığı güncel değerle doğrulanır.
      await lockEventForWrite(tx, event.id);
      // Başvuru gönderimi de bu satırı kilitler: tarih değişirken aynı anda gelen başvuru ya eskisine ya yenisine göre karara bağlanır.
      const existing = await tx
        .select()
        .from(eventStages)
        .where(eq(eventStages.eventId, event.id))
        .for('update');
      const before = new Map(existing.map((row) => [row.stage, row]));

      const old = before.get('application');
      const next = input.application;
      const applicationChanged =
        !old ||
        old.startsAt.getTime() !== next.startsAt.getTime() ||
        old.endsAt.getTime() !== next.endsAt.getTime();
      if (applicationChanged) {
        const [finalList] = await tx
          .select({ id: selectionLists.id })
          .from(selectionLists)
          .where(and(eq(selectionLists.eventId, event.id), eq(selectionLists.status, 'final')))
          .limit(1);
        if (finalList) {
          throw invalidState('Seçim listesi kesinleştiği için başvuru tarihleri değiştirilemez.');
        }
      }

      const [settings] = await tx
        .select({ lastResponseAt: eventSettings.lastResponseAt })
        .from(eventSettings)
        .where(eq(eventSettings.eventId, event.id));
      if (settings?.lastResponseAt && settings.lastResponseAt >= input.training.startsAt) {
        throw invalidState(
          `Eğitim, son yanıt tarihinden (${formatIstanbul(settings.lastResponseAt)}) önce başlayamaz. ` +
            'Önce Kurallar sayfasında son yanıt tarihini değiştir.',
        );
      }

      for (const stage of EVENT_STAGES) {
        const { startsAt, endsAt } = input[stage];
        await tx
          .insert(eventStages)
          .values({ eventId: event.id, stage, startsAt, endsAt })
          .onConflictDoUpdate({
            target: [eventStages.eventId, eventStages.stage],
            set: { startsAt, endsAt, updatedAt: sql`now()` },
          });
      }

      const show = (window?: { startsAt: Date; endsAt: Date }) =>
        window ? { startsAt: window.startsAt, endsAt: window.endsAt } : null;
      await this.audit.record(tx, actor, {
        action: 'event_stages.updated',
        entityType: 'event',
        entityId: event.id,
        eventId: event.id,
        details: {
          before: Object.fromEntries(EVENT_STAGES.map((stage) => [stage, show(before.get(stage))])),
          after: Object.fromEntries(EVENT_STAGES.map((stage) => [stage, show(input[stage])])),
        },
      });
    });
  }

  async updateQuota(actor: Actor, event: EventContext, category: Category, input: UpdateQuotaInput) {
    await this.db.transaction(async (tx) => {
      await lockEventForWrite(tx, event.id);
      // Satır yoksa boş olarak açılır (aynı anda iki istek gelse de biri yeterlidir), sonra kilitlenir.
      await tx
        .insert(categoryQuotas)
        .values({ eventId: event.id, category, capacity: 0, waitlistCapacity: 0 })
        .onConflictDoNothing();
      const [row] = await tx
        .select()
        .from(categoryQuotas)
        .where(and(eq(categoryQuotas.eventId, event.id), eq(categoryQuotas.category, category)))
        .for('update');
      if (!row) throw notFound('Kontenjan');
      if (input.capacity < row.occupied) {
        throw invalidState(`Dolu yerin altına inilemez: ${row.occupied} kişi davetli ya da onaylı`);
      }
      await tx
        .update(categoryQuotas)
        .set({
          capacity: input.capacity,
          waitlistCapacity: input.waitlistCapacity,
          updatedAt: sql`now()`,
        })
        .where(and(eq(categoryQuotas.eventId, event.id), eq(categoryQuotas.category, category)));
      await this.audit.record(tx, actor, {
        action: 'quota.updated',
        entityType: 'category_quota',
        eventId: event.id,
        reason: input.reason,
        details: {
          category,
          before: { capacity: row.capacity, waitlistCapacity: row.waitlistCapacity },
          after: { capacity: input.capacity, waitlistCapacity: input.waitlistCapacity },
        },
      });
    });
  }

  async updateSettings(actor: Actor, event: EventContext, patch: UpdateSettingsInput) {
    await this.db.transaction(async (tx) => {
      // Takvim güncellemesiyle aynı kilit (yukarıya bak): son yanıt tarihi, güncel eğitim başlangıcıyla karşılaştırılır.
      await lockEventForWrite(tx, event.id);
      const [current] = await tx
        .select()
        .from(eventSettings)
        .where(eq(eventSettings.eventId, event.id))
        .for('update');
      if (!current) throw notFound('Etkinlik ayarları');
      // Açıklanmış jüri sonuçları geri çekilemez: zaman, veritabanı saatiyle geçtiyse artık değişmez.
      if (
        current.juryResultsAt &&
        patch.juryResultsAt !== undefined &&
        patch.juryResultsAt?.getTime() !== current.juryResultsAt.getTime() &&
        current.juryResultsAt <= (await databaseNow(tx))
      ) {
        throw invalidState('Jüri sonuçları açıklandı; açıklanma zamanı değiştirilemez.');
      }

      // Şema yalnızca gelen alanlara bakar; tek bir tarih değişse de diğerleriyle birlikte tutarlı kalmalı.
      const problems = settingsProblems({ ...settingsView(current), ...patch }).map(({ paths, message }) => ({
        path: paths.find((path) => path in patch) ?? paths[0]!,
        message,
      }));
      if (patch.lastResponseAt) {
        const [training] = await tx
          .select({ startsAt: eventStages.startsAt })
          .from(eventStages)
          .where(and(eq(eventStages.eventId, event.id), eq(eventStages.stage, 'training')));
        if (training && patch.lastResponseAt >= training.startsAt) {
          problems.push({
            path: 'lastResponseAt',
            message: `Son yanıt tarihi, eğitimin başlangıcından (${formatIstanbul(training.startsAt)}) önce olmalı`,
          });
        }
      }
      if (problems.length > 0) {
        const fields: Record<string, string[]> = {};
        for (const { path, message } of problems) (fields[path] ??= []).push(message);
        throw new AppError('VALIDATION_FAILED', 'Bazı alanları düzeltmen gerekiyor.', fields);
      }

      const { changed, before, after, isEmpty } = diffFields(current, settingsColumns(patch));
      if (isEmpty) return;
      await tx
        .update(eventSettings)
        .set({ ...changed, updatedAt: sql`now()` })
        .where(eq(eventSettings.eventId, event.id));
      await this.audit.record(tx, actor, {
        action: 'event_settings.updated',
        entityType: 'event_settings',
        entityId: event.id,
        eventId: event.id,
        details: { before, after },
      });
    });
  }
}
