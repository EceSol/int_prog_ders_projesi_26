import { Inject, Injectable } from '@nestjs/common';
import { and, eq, exists, gt, inArray, isNull, lte, ne, notExists, sql } from 'drizzle-orm';
import { databaseNow, formatIstanbul } from '../../common/time.js';
import { ENV, type Env } from '../../config/env.js';
import { DB, type Db, type Tx } from '../../db/client.js';
import {
  applications,
  criteriaSets,
  eventRoles,
  events,
  eventStages,
  games,
  gameVersions,
  juryEvaluations,
  notifications,
  participants,
  teamMembers,
  teams,
  trainings,
  trainingStaff,
  users,
} from '../../db/schema/index.js';
import { AttendanceService } from '../attendance/attendance.service.js';
import { lockEvent } from '../events/event-lock.js';
import { effectiveDeadline, loadJam } from '../jam/jam-rules.js';
import { readResultsClock } from '../jury/jury.helpers.js';
import { MailService } from '../mail/mail.service.js';

/** Son tarihten bu kadar önce hatırlatılır. */
const BEFORE_MS = 24 * 60 * 60 * 1000;

interface Person {
  userId: string;
  email: string;
}
interface Reminder {
  /** Hedef zamanı da taşır: tarih değişirse yeni tarih için bir kez daha hatırlatılır. */
  key: string;
  people: Person[];
  title: string;
  message: string;
  path: string;
  /** Başvuru oturumu panele giremez; adaya yalnızca e-posta gider. */
  emailOnly?: boolean;
}
/** Yoklamanın girilmesi için oturumdan sonra beklenen süre. */
const ATTENDANCE_ENTRY_MS = 24 * 60 * 60 * 1000;

interface Window {
  eventId: string;
  now: Date;
  until: Date;
}

const person = { userId: users.id, email: users.email };

/**
 * Otomatik hatırlatmalar (yönerge §14): gönderilmemiş başvuru, yaklaşan eğitim, kesinleşmemiş oyun teslimi ve
 * tamamlanmamış jüri değerlendirmesi; ayrıca devam koşulunun altına düşen katılımcıya uyarı (§08). Davet yanıtının
 * hatırlatması kabul modülündedir (`invitation.remind`).
 */
@Injectable()
export class RemindersService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(ENV) private readonly env: Env,
    private readonly mail: MailService,
    private readonly attendance: AttendanceService,
  ) {}

  /** Yinelenen çalıştırma zararsızdır: bildirim ve e-posta anahtarları tekildir. */
  async tick() {
    const published = await this.db
      .select({ id: events.id })
      .from(events)
      .where(eq(events.status, 'published'));
    for (const { id } of published) {
      await this.db.transaction(async (tx) => {
        // Kilit, son tarihi değiştiren ya da başvuruyu gönderen işlemle hatırlatmayı sıraya sokar.
        const event = await lockEvent(tx, id);
        if (event.status !== 'published') return;
        const now = await databaseNow(tx);
        const window = { eventId: id, now, until: new Date(now.getTime() + BEFORE_MS) };
        const reminders = [
          await this.unsentApplications(tx, window),
          ...(await this.upcomingTrainings(tx, window)),
          ...(await this.unfinishedSubmissions(tx, window)),
          await this.pendingEvaluations(tx, window),
          await this.lowAttendance(tx, window),
        ];
        for (const reminder of reminders) if (reminder) await this.deliver(tx, event, reminder);
      });
    }
  }

  private async deliver(tx: Tx, event: { id: string; name: string }, reminder: Reminder) {
    if (reminder.people.length === 0) return;
    if (!reminder.emailOnly) {
      await tx
        .insert(notifications)
        .values(
          reminder.people.map(({ userId }) => ({
            userId,
            eventId: event.id,
            dedupeKey: reminder.key,
            title: reminder.title,
            body: reminder.message,
            link: reminder.path,
          })),
        )
        .onConflictDoNothing();
    }
    for (const to of reminder.people) {
      await this.mail.enqueue(tx, {
        dedupeKey: `${reminder.key}:${to.userId}`,
        template: 'event_reminder',
        to,
        eventId: event.id,
        data: {
          eventName: event.name,
          title: reminder.title,
          message: reminder.message,
          url: this.env.APP_URL + reminder.path,
        },
      });
    }
  }

  private async unsentApplications(tx: Tx, window: Window): Promise<Reminder | null> {
    const [stage] = await tx
      .select({ endsAt: eventStages.endsAt })
      .from(eventStages)
      .where(and(eq(eventStages.eventId, window.eventId), eq(eventStages.stage, 'application')));
    const deadline = stage?.endsAt;
    if (!deadline || !isNear(deadline, window)) return null;
    const people = await tx
      .select(person)
      .from(applications)
      .innerJoin(users, eq(users.id, applications.applicantId))
      .where(
        and(
          eq(applications.eventId, window.eventId),
          eq(applications.status, 'draft'),
          ne(users.status, 'disabled'),
        ),
      );
    return {
      key: key('application', window.eventId, deadline),
      people,
      title: 'Başvurunu henüz göndermedin',
      message: `Başvurun taslak olarak duruyor. Son gönderme zamanı ${formatIstanbul(deadline)}.`,
      path: `/basvuru/${window.eventId}`,
      emailOnly: true,
    };
  }

  private async upcomingTrainings(tx: Tx, { eventId, now, until }: Window): Promise<Reminder[]> {
    const rows = await tx
      .select()
      .from(trainings)
      .where(
        and(
          eq(trainings.eventId, eventId),
          eq(trainings.status, 'planned'),
          gt(trainings.startsAt, now),
          lte(trainings.startsAt, until),
        ),
      );
    if (rows.length === 0) return [];
    const attendees = await tx
      .select(person)
      .from(participants)
      .innerJoin(users, eq(users.id, participants.userId))
      .where(
        and(eq(participants.eventId, eventId), eq(participants.status, 'active'), eq(users.status, 'active')),
      );
    const staff = await tx
      .select({ ...person, trainingId: trainingStaff.trainingId })
      .from(trainingStaff)
      .innerJoin(users, eq(users.id, trainingStaff.userId))
      .where(
        and(
          inArray(
            trainingStaff.trainingId,
            rows.map(({ id }) => id),
          ),
          eq(users.status, 'active'),
        ),
      );
    return rows.map((training) => ({
      key: key('training', training.id, training.startsAt),
      people: [...attendees, ...staff.filter(({ trainingId }) => trainingId === training.id)],
      title: `Yaklaşan eğitim: ${training.title}`,
      message: `${formatIstanbul(training.startsAt)}${training.location ? ` · ${training.location}` : ''}`,
      path: `/panel/${eventId}/egitimler/${training.id}`,
    }));
  }

  private async unfinishedSubmissions(tx: Tx, window: Window): Promise<Reminder[]> {
    const { eventId, now } = window;
    const jam = await loadJam(tx, eventId);
    if (!jam || jam.startsAt > now) return [];
    const waiting = await tx
      .select({ id: teams.id })
      .from(teams)
      .where(
        and(
          eq(teams.eventId, eventId),
          notExists(
            tx
              .select({ one: sql`1` })
              .from(games)
              .innerJoin(gameVersions, eq(gameVersions.gameId, games.id))
              .where(and(eq(games.teamId, teams.id), eq(gameVersions.isFinal, true))),
          ),
        ),
      );
    const reminders: Reminder[] = [];
    for (const { id } of waiting) {
      const { deadline } = await effectiveDeadline(tx, eventId, id, jam);
      if (!isNear(deadline, window)) continue;
      const people = await tx
        .select(person)
        .from(teamMembers)
        .innerJoin(participants, eq(participants.id, teamMembers.participantId))
        .innerJoin(users, eq(users.id, participants.userId))
        .where(
          and(
            eq(teamMembers.teamId, id),
            isNull(teamMembers.leftAt),
            eq(participants.status, 'active'),
            eq(users.status, 'active'),
          ),
        );
      reminders.push({
        key: key('submission', id, deadline),
        people,
        title: 'Oyun teslimi yaklaşıyor',
        message: `Takımının kesinleşmiş teslimi yok. Son teslim zamanı ${formatIstanbul(deadline)}.`,
        path: `/panel/${eventId}/jam`,
      });
    }
    return reminders;
  }

  /**
   * Devam koşulunun altındaki katılımcı her oturum için bir kez uyarılır. Kaydı olmayan kişi yok sayıldığından
   * oturum ancak bir gün sonra hesaba girer: eğitmen yoklamayı oturumdan sonra da girebilir.
   */
  private async lowAttendance(tx: Tx, { eventId, now }: Window): Promise<Reminder | null> {
    const recorded = new Date(now.getTime() - ATTENDANCE_ENTRY_MS);
    const { items, finishedSessions, threshold } = await this.attendance.summary(
      { id: eventId },
      tx,
      recorded,
    );
    const below = items.filter((item) => item.below).map((item) => item.participantId);
    if (below.length === 0) return null;
    const people = await tx
      .select(person)
      .from(participants)
      .innerJoin(users, eq(users.id, participants.userId))
      .where(and(inArray(participants.id, below), eq(users.status, 'active')));
    return {
      key: `reminder:attendance:${eventId}:${finishedSessions}`,
      people,
      title: 'Devam oranın sınırın altında',
      message: `Tamamlanan ${finishedSessions} oturuma göre devam oranın gereken %${threshold} oranının altında.`,
      path: `/panel/${eventId}/devam`,
    };
  }

  private async pendingEvaluations(tx: Tx, window: Window): Promise<Reminder | null> {
    const { announcesAt: deadline } = await readResultsClock(tx, window.eventId);
    if (!deadline || !isNear(deadline, window)) return null;
    const people = await tx
      .select(person)
      .from(eventRoles)
      .innerJoin(users, eq(users.id, eventRoles.userId))
      .where(
        and(
          eq(eventRoles.eventId, window.eventId),
          eq(eventRoles.role, 'jury'),
          eq(users.status, 'active'),
          exists(
            tx
              .select({ one: sql`1` })
              .from(juryEvaluations)
              .innerJoin(criteriaSets, eq(criteriaSets.id, juryEvaluations.criteriaSetId))
              .innerJoin(gameVersions, eq(gameVersions.id, juryEvaluations.gameVersionId))
              .where(
                and(
                  eq(juryEvaluations.eventId, window.eventId),
                  eq(juryEvaluations.jurorId, users.id),
                  ne(juryEvaluations.status, 'submitted'),
                  eq(criteriaSets.status, 'active'),
                  eq(gameVersions.isFinal, true),
                ),
              ),
          ),
        ),
      );
    return {
      key: key('evaluation', window.eventId, deadline),
      people,
      title: 'Tamamlanmamış değerlendirmen var',
      message: `Sonuçların açıklanma zamanı ${formatIstanbul(deadline)}.`,
      path: `/panel/${window.eventId}/degerlendirme`,
    };
  }
}

const key = (kind: string, id: string, at: Date) => `reminder:${kind}:${id}:${at.getTime()}`;
const isNear = (at: Date, { now, until }: Window) => at > now && at <= until;
