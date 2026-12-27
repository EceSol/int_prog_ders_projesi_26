import type {
  AnnouncementEmailTemplate,
  AnnouncementEmailTemplateInput,
  AnnouncementInput,
  EventRole,
} from '@gamejam/shared';
import { SUPPORT_STAFF_ROLES } from '@gamejam/shared';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { and, arrayOverlaps, desc, eq, inArray, isNotNull, isNull, like, lte, or, sql } from 'drizzle-orm';
import type { Actor, EventContext } from '../../common/access/access.js';
import { AuditService } from '../../common/audit/audit.service.js';
import { invalidState, notFound } from '../../common/errors/app-error.js';
import { databaseNow } from '../../common/time.js';
import { ENV, type Env } from '../../config/env.js';
import { DB, type Db, type DbOrTx, type Tx } from '../../db/client.js';
import {
  announcements,
  emailTemplates,
  eventRoles,
  events,
  notifications,
  users,
} from '../../db/schema/index.js';
import { lockEvent, lockEventForWrite } from '../events/event-lock.js';
import { MailHooks } from '../mail/mail.hooks.js';
import { MailService } from '../mail/mail.service.js';
import { MAIL_TEMPLATES } from '../mail/templates.js';

const announcementTemplateKey = 'announcement';
const key = (id: string) => 'announcement:' + id;
function audience(db: DbOrTx, eventId: string, roles: EventRole[], userId?: string) {
  return db
    .selectDistinct({ userId: users.id, email: users.email })
    .from(eventRoles)
    .innerJoin(users, eq(users.id, eventRoles.userId))
    .where(
      and(
        eq(eventRoles.eventId, eventId),
        eq(users.status, 'active'),
        inArray(eventRoles.role, roles),
        userId ? eq(users.id, userId) : undefined,
      ),
    );
}

@Injectable()
export class AnnouncementsService implements OnModuleInit {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(ENV) private readonly env: Env,
    private readonly mail: MailService,
    private readonly hooks: MailHooks,
    private readonly audit: AuditService,
  ) {}
  onModuleInit() {
    this.hooks.onBeforeSend([announcementTemplateKey], async (db, delivery) => {
      const { userId, eventId, data } = delivery;
      const skip = 'Duyuru veya alıcı artık uygun değil.';
      if (!userId || !eventId || typeof data.announcementId !== 'string') return skip;
      const [item] = await db
        .select({ roles: announcements.targetRoles })
        .from(announcements)
        .innerJoin(events, eq(events.id, announcements.eventId))
        .where(
          and(
            eq(announcements.id, data.announcementId),
            eq(events.id, eventId),
            eq(events.status, 'published'),
            isNotNull(announcements.dispatchedAt),
          ),
        );
      if (!item) return skip;
      const [person] = await audience(db, eventId, item.roles, userId);
      return person?.email === delivery.toEmail ? null : skip;
    });
  }

  async getEmailTemplate(eventId: string, db: DbOrTx = this.db): Promise<AnnouncementEmailTemplate> {
    const [row] = await db
      .select({ eventId: emailTemplates.eventId, subject: emailTemplates.subject, body: emailTemplates.body })
      .from(emailTemplates)
      .where(
        and(
          eq(emailTemplates.key, announcementTemplateKey),
          or(eq(emailTemplates.eventId, eventId), isNull(emailTemplates.eventId)),
        ),
      )
      .orderBy(sql`${emailTemplates.eventId} nulls last`)
      .limit(1);
    const { subject, body } = row ?? MAIL_TEMPLATES[announcementTemplateKey];
    return { subject, body, custom: row?.eventId === eventId };
  }

  async updateEmailTemplate(actor: Actor, event: EventContext, input: AnnouncementEmailTemplateInput) {
    return this.db.transaction(async (tx): Promise<AnnouncementEmailTemplate> => {
      await lockEventForWrite(tx, event.id);
      const values = { subject: input.subject, body: input.body, updatedBy: actor.userId };
      const [row] = await tx
        .insert(emailTemplates)
        .values({ ...values, eventId: event.id, key: announcementTemplateKey })
        .onConflictDoUpdate({ target: [emailTemplates.eventId, emailTemplates.key], set: values })
        .returning({ id: emailTemplates.id });
      if (!row) throw new Error('Duyuru e-posta şablonu kaydedilemedi');
      await this.audit.record(tx, actor, {
        action: 'announcement_email_template.updated',
        entityType: 'email_template',
        entityId: row.id,
        eventId: event.id,
      });
      return { subject: input.subject, body: input.body, custom: true };
    });
  }

  async resetEmailTemplate(actor: Actor, event: EventContext) {
    return this.db.transaction(async (tx) => {
      await lockEventForWrite(tx, event.id);
      const [row] = await tx
        .delete(emailTemplates)
        .where(and(eq(emailTemplates.eventId, event.id), eq(emailTemplates.key, announcementTemplateKey)))
        .returning({ id: emailTemplates.id });
      if (row)
        await this.audit.record(tx, actor, {
          action: 'announcement_email_template.reset',
          entityType: 'email_template',
          entityId: row.id,
          eventId: event.id,
        });
      return this.getEmailTemplate(event.id, tx);
    });
  }

  async create(actor: Actor, event: EventContext, input: AnnouncementInput) {
    return this.db.transaction(async (tx) => {
      const current = await lockEventForWrite(tx, event.id);
      if (current.status !== 'published') throw invalidState('Önce etkinliği yayımla.');
      const now = await databaseNow(tx);
      const [item] = await tx
        .insert(announcements)
        .values({ ...input, eventId: event.id, createdBy: actor.userId, publishAt: input.publishAt ?? now })
        .returning();
      if (!item) throw new Error('Duyuru kaydedilemedi');
      await this.audit.record(tx, actor, {
        action: 'announcement.created',
        entityType: 'announcement',
        entityId: item.id,
        eventId: event.id,
        details: { roles: item.targetRoles, public: item.isPublic, publishAt: item.publishAt },
      });
      if (item.publishAt <= now) await this.deliver(tx, item, current.name);
      return { id: item.id };
    });
  }

  /** Etkinlik kilidi altında dağıtım ve giden posta kayıtları birlikte tamamlanır. */
  private async deliver(tx: Tx, item: typeof announcements.$inferSelect, eventName: string) {
    const people = await audience(tx, item.eventId, item.targetRoles);
    const link = `/panel/${item.eventId}/duyurular`;
    for (const to of people) {
      await tx
        .insert(notifications)
        .values({
          eventId: item.eventId,
          userId: to.userId,
          dedupeKey: key(item.id),
          title: item.title,
          body: item.body,
          link,
        })
        .onConflictDoNothing();
      if (item.sendEmail)
        await this.mail.enqueue(tx, {
          dedupeKey: key(item.id) + ':' + to.userId,
          template: announcementTemplateKey,
          to,
          eventId: item.eventId,
          data: {
            eventName,
            announcementId: item.id,
            title: item.title,
            body: item.body,
            url: this.env.APP_URL + link,
          },
        });
    }
    await tx
      .update(announcements)
      .set({ dispatchedAt: sql`clock_timestamp()` })
      .where(eq(announcements.id, item.id));
  }

  async tick() {
    const due = await this.db
      .select({ id: announcements.id, eventId: announcements.eventId })
      .from(announcements)
      .innerJoin(events, eq(announcements.eventId, events.id))
      .where(
        and(
          eq(events.status, 'published'),
          isNull(announcements.dispatchedAt),
          lte(announcements.publishAt, sql`clock_timestamp()`),
        ),
      )
      .orderBy(announcements.publishAt)
      .limit(100);
    for (const row of due)
      await this.db.transaction(async (tx) => {
        const event = await lockEvent(tx, row.eventId);
        if (event.status !== 'published') return;
        const [item] = await tx
          .select()
          .from(announcements)
          .where(
            and(
              eq(announcements.id, row.id),
              isNull(announcements.dispatchedAt),
              lte(announcements.publishAt, sql`clock_timestamp()`),
            ),
          );
        if (item) await this.deliver(tx, item, event.name);
      });
  }

  async cancel(actor: Actor, event: EventContext, id: string) {
    await this.db.transaction(async (tx) => {
      await lockEventForWrite(tx, event.id);
      const [item] = await tx
        .delete(announcements)
        .where(
          and(
            eq(announcements.eventId, event.id),
            eq(announcements.id, id),
            isNull(announcements.dispatchedAt),
          ),
        )
        .returning({ id: announcements.id });
      if (!item) throw notFound('Bekleyen duyuru');
      await this.audit.record(tx, actor, {
        eventId: event.id,
        action: 'announcement.cancelled',
        entityType: 'announcement',
        entityId: id,
      });
    });
  }

  async list(actor: Actor, event: EventContext) {
    const manage = actor.isAdmin || event.roles.includes('organizer');
    const items = await this.db
      .select({
        id: announcements.id,
        title: announcements.title,
        body: announcements.body,
        publishAt: announcements.publishAt,
        dispatchedAt: announcements.dispatchedAt,
        isPublic: announcements.isPublic,
        targetRoles: announcements.targetRoles,
        sendEmail: announcements.sendEmail,
        notificationId: notifications.id,
        readAt: notifications.readAt,
      })
      .from(announcements)
      .leftJoin(
        notifications,
        and(
          eq(notifications.userId, actor.userId),
          eq(notifications.dedupeKey, sql`'announcement:' || ${announcements.id}::text`),
        ),
      )
      .where(
        and(
          eq(announcements.eventId, event.id),
          manage
            ? undefined
            : and(
                isNotNull(announcements.dispatchedAt),
                arrayOverlaps(announcements.targetRoles, event.roles),
                isNotNull(notifications.id),
              ),
        ),
      )
      .orderBy(desc(announcements.publishAt));
    const staff = actor.isAdmin || SUPPORT_STAFF_ROLES.some((role) => event.roles.includes(role));
    const personal = await this.db
      .select({
        id: notifications.id,
        title: notifications.title,
        body: notifications.body,
        link: notifications.link,
        createdAt: notifications.createdAt,
        readAt: notifications.readAt,
      })
      .from(notifications)
      .where(
        and(
          eq(notifications.eventId, event.id),
          eq(notifications.userId, actor.userId),
          or(
            like(notifications.dedupeKey, 'reminder:%'),
            like(notifications.dedupeKey, 'support-resolved:%'),
            staff ? like(notifications.dedupeKey, 'support-opened:%') : undefined,
            manage ? like(notifications.dedupeKey, 'media-report:%') : undefined,
          ),
        ),
      )
      .orderBy(desc(notifications.createdAt), desc(notifications.id));
    return { manage, items, personal };
  }

  async markRead(actor: Actor, event: EventContext, id: string) {
    const [record] = await this.db
      .update(notifications)
      .set({ readAt: sql`coalesce(${notifications.readAt},clock_timestamp())` })
      .where(
        and(
          eq(notifications.id, id),
          eq(notifications.eventId, event.id),
          eq(notifications.userId, actor.userId),
        ),
      )
      .returning({ id: notifications.id });
    if (!record) throw notFound('Bildirim');
  }

  async publicList(slug: string) {
    return this.db
      .select({ title: announcements.title, body: announcements.body, publishAt: announcements.publishAt })
      .from(announcements)
      .innerJoin(events, eq(events.id, announcements.eventId))
      .where(
        and(
          eq(events.slug, slug),
          inArray(events.status, ['published', 'archived']),
          eq(announcements.isPublic, true),
          isNotNull(announcements.dispatchedAt),
        ),
      )
      .orderBy(desc(announcements.publishAt));
  }
}
