import { Inject, Injectable } from '@nestjs/common';
import { and, asc, desc, eq, inArray, isNotNull, sql } from 'drizzle-orm';
import type { Actor } from '../../common/access/access.js';
import { notFound } from '../../common/errors/app-error.js';
import { DB, type Db } from '../../db/client.js';
import {
  applications,
  categoryQuotas,
  emailDeliveries,
  events,
  invitations,
  participants,
  selectionEntries,
  selectionLists,
  users,
} from '../../db/schema/index.js';
import { invitationDue, loadLimits, waitlistOpen } from './limits.js';

/** Son davet e-postasının durumu (gönderildi mi, hata mı, belirsiz mi). */
const lastInvitationMail = sql<{ status: string; lastError: string | null } | null>`(
  select json_build_object('status', d.status, 'lastError', d.last_error)
  from ${emailDeliveries} d
  where d.template_key in ('invitation', 'invitation_activate')
    and d.data ->> 'invitationId' = ${invitations.id}::text
  order by d.created_at desc
  limit 1
)`;

/** Ekranlar için okuma. Davet durumu okunurken saate bakılır: süresi geçmiş davet "süresi doldu" görünür. */
@Injectable()
export class AdmissionReadService {
  constructor(@Inject(DB) private readonly db: Db) {}

  /** Organizatörün kabul ekranı: kontenjan, davetler, yedek sırası, katılımcılar. */
  async overview(eventId: string) {
    const l = await loadLimits(this.db, eventId);
    const [list] = await this.db
      .select({
        id: selectionLists.id,
        version: selectionLists.version,
        finalizedAt: selectionLists.finalizedAt,
        publishedAt: selectionLists.publishedAt,
      })
      .from(selectionLists)
      .where(and(eq(selectionLists.eventId, eventId), eq(selectionLists.status, 'final')));
    const [published] = await this.db
      .select({ publishedAt: selectionLists.publishedAt })
      .from(selectionLists)
      .where(and(eq(selectionLists.eventId, eventId), isNotNull(selectionLists.publishedAt)))
      .orderBy(asc(selectionLists.publishedAt))
      .limit(1);

    const quotas = await this.db
      .select({
        category: categoryQuotas.category,
        capacity: categoryQuotas.capacity,
        occupied: categoryQuotas.occupied,
      })
      .from(categoryQuotas)
      .where(eq(categoryQuotas.eventId, eventId))
      .orderBy(asc(categoryQuotas.category));
    const counts = await this.db
      .select({
        category: applications.category,
        status: applications.status,
        total: sql<number>`count(*)`.mapWith(Number),
      })
      .from(applications)
      .where(
        and(
          eq(applications.eventId, eventId),
          inArray(applications.status, ['invited', 'confirmed', 'waitlisted']),
        ),
      )
      .groupBy(applications.category, applications.status);
    const count = (category: string, status: string) =>
      counts.find((row) => row.category === category && row.status === status)?.total ?? 0;

    const invitationRows = await this.db
      .select({
        id: invitations.id,
        applicationId: invitations.applicationId,
        fullName: applications.fullName,
        category: applications.category,
        status: invitations.status,
        attempt: invitations.attempt,
        sentAt: invitations.sentAt,
        expiresAt: invitations.expiresAt,
        respondedAt: invitations.respondedAt,
        createdAt: invitations.createdAt,
        mail: lastInvitationMail,
      })
      .from(invitations)
      .innerJoin(applications, eq(applications.id, invitations.applicationId))
      .where(eq(invitations.eventId, eventId))
      .orderBy(desc(invitations.createdAt));

    const waitlist = await this.db
      .select({
        applicationId: applications.id,
        fullName: applications.fullName,
        category: selectionEntries.category,
        rank: selectionEntries.rank,
        status: applications.status,
      })
      .from(selectionEntries)
      .innerJoin(
        selectionLists,
        and(eq(selectionLists.id, selectionEntries.listId), eq(selectionLists.status, 'final')),
      )
      .innerJoin(applications, eq(applications.id, selectionEntries.applicationId))
      .where(
        and(
          eq(selectionEntries.eventId, eventId),
          inArray(applications.status, ['waitlisted', 'expired', 'selected']),
        ),
      )
      .orderBy(asc(selectionEntries.category), asc(selectionEntries.rank));

    const participantRows = await this.db
      .select({
        id: participants.id,
        applicationId: participants.applicationId,
        fullName: applications.fullName,
        category: participants.category,
        status: participants.status,
        confirmedAt: participants.confirmedAt,
        endedAt: participants.endedAt,
      })
      .from(participants)
      .innerJoin(applications, eq(applications.id, participants.applicationId))
      .where(eq(participants.eventId, eventId))
      .orderBy(asc(participants.confirmedAt));

    return {
      now: l.now,
      settings: {
        selectionResultsAt: l.selectionResultsAt,
        invitationHours: l.invitationHours,
        minResponseHours: l.minResponseHours,
        autoInviteWaitlist: l.autoInviteWaitlist,
        waitlistCutoff: l.waitlistCutoff,
        lastResponse: l.lastResponse,
        waitlistOpen: waitlistOpen(l),
      },
      finalList: list ?? null,
      publishedAt: published?.publishedAt ?? null,
      quotas: quotas.map((quota) => ({
        ...quota,
        confirmed: count(quota.category, 'confirmed'),
        pending: count(quota.category, 'invited'),
        waitlisted: count(quota.category, 'waitlisted'),
      })),
      invitations: invitationRows.map((row) => ({
        ...row,
        status: invitationDue(row, l) ? ('expired' as const) : row.status,
      })),
      waitlist,
      participants: participantRows,
    };
  }

  /**
   * Kişinin davetleri (panelin üstünde "yanıt bekleyen davetin var" için). Önce yanıtlanabilir olanlar gelir:
   * yayındaki etkinlikte bekleyen davet, kapanmış davetlerin arkasında kalıp sınırın dışına düşmez.
   */
  async mine(actor: Actor) {
    const rows = await this.db
      .select({
        id: invitations.id,
        eventId: invitations.eventId,
        eventName: events.name,
        eventStatus: events.status,
        category: applications.category,
        status: invitations.status,
        sentAt: invitations.sentAt,
        expiresAt: invitations.expiresAt,
        createdAt: invitations.createdAt,
      })
      .from(invitations)
      .innerJoin(applications, eq(applications.id, invitations.applicationId))
      .innerJoin(events, eq(events.id, invitations.eventId))
      .where(eq(applications.applicantId, actor.userId))
      .orderBy(
        sql`(${invitations.status} = 'pending' and ${events.status} = 'published') desc`,
        desc(invitations.createdAt),
      )
      .limit(20);
    const result = [];
    for (const row of rows) {
      const l = await loadLimits(this.db, row.eventId);
      result.push({ ...row, status: invitationDue(row, l) ? ('expired' as const) : row.status });
    }
    return result;
  }

  /** Davet sayfası: yalnızca sahibine açık. Kurallar ve devam koşulu burada onaylanır. */
  async detail(actor: Actor, invitationId: string) {
    const [row] = await this.db
      .select({
        id: invitations.id,
        eventId: invitations.eventId,
        eventName: events.name,
        eventSlug: events.slug,
        eventStatus: events.status,
        applicantId: applications.applicantId,
        fullName: applications.fullName,
        category: applications.category,
        status: invitations.status,
        sentAt: invitations.sentAt,
        expiresAt: invitations.expiresAt,
        respondedAt: invitations.respondedAt,
        userStatus: users.status,
        /** Onaydan sonra ayrıldıysa ya da çıkarıldıysa davet "kabul edildi" kalır; güncel durum buradadır. */
        participantStatus: participants.status,
      })
      .from(invitations)
      .innerJoin(applications, eq(applications.id, invitations.applicationId))
      .innerJoin(events, eq(events.id, invitations.eventId))
      .innerJoin(users, eq(users.id, applications.applicantId))
      .leftJoin(participants, eq(participants.applicationId, applications.id))
      .where(eq(invitations.id, invitationId));
    if (!row || row.applicantId !== actor.userId) throw notFound('Davet');
    const l = await loadLimits(this.db, row.eventId);
    const { applicantId, userStatus, ...invitation } = row;
    void applicantId; // Yanıta kişinin kimliği konmaz.
    return {
      ...invitation,
      status: invitationDue(row, l) ? ('expired' as const) : row.status,
      /** Parolasını henüz belirlemediyse önce hesabını etkinleştirmeli (davet e-postasındaki bağlantı). */
      needsActivation: userStatus === 'pending',
      /** Başvuru oturumuyla bakıyorsa kabul için tam oturumla giriş yapmalı. */
      signedInFully: actor.scope === 'full',
      attendanceThreshold: l.attendanceThreshold,
      now: l.now,
    };
  }
}
