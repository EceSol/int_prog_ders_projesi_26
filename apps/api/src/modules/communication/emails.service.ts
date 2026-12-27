import {
  type AnnouncementEmailTemplate,
  type AnnouncementEmailTemplateInput,
  type EmailDeliveriesQuery,
  type EmailDeliveryView,
  emailTemplateSchema,
  type EmailTemplateInfo,
  type Page,
} from '@gamejam/shared';
import { Inject, Injectable } from '@nestjs/common';
import { and, count, desc, eq, isNull, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Actor, EventContext } from '../../common/access/access.js';
import { AuditService } from '../../common/audit/audit.service.js';
import { AppError, invalidState, notFound } from '../../common/errors/app-error.js';
import { DB, type Db, type DbOrTx } from '../../db/client.js';
import { emailDeliveries, emailTemplates, users } from '../../db/schema/index.js';
import { lockEventForWrite } from '../events/event-lock.js';
import { MailService } from '../mail/mail.service.js';
import { isMailTemplateKey, MAIL_TEMPLATES, type MailTemplateKey } from '../mail/templates.js';

/** Hesap e-postaları etkinliğe bağlı değildir; organizatör onların metnini değiştiremez. */
const ACCOUNT_TEMPLATES: readonly MailTemplateKey[] = [
  'account_activation',
  'password_reset',
  'applicant_sign_in',
];
/** Yanıt süresi davet e-postasıyla başlar; yeniden gönderim o kuralı bilen Kabul ekranındadır. */
const INVITATIONS: readonly string[] = ['invitation', 'invitation_activate'];

/** Bağlantısı olan şablonun metninden bağlantı çıkarılamaz: alıcı ne yapacağını bulamaz. */
const LINKS = ['link', 'url'];

function variablesOf(key: MailTemplateKey) {
  const { subject, body } = MAIL_TEMPLATES[key];
  const used = [...`${subject}\n${body}`.matchAll(/\{\{ (\w+) \}\}/g)].map(([, name]) => name!);
  return [...new Set(['name', ...used])];
}

/** Etkinliğin e-postaları: düzenlenebilir şablonlar ve gönderim durumu (yönerge §05, §14). */
@Injectable()
export class EmailsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly mail: MailService,
    private readonly audit: AuditService,
  ) {}

  async templates(eventId: string): Promise<EmailTemplateInfo[]> {
    const rows = await this.db
      .select({ key: emailTemplates.key })
      .from(emailTemplates)
      .where(eq(emailTemplates.eventId, eventId));
    const custom = new Set(rows.map(({ key }) => key));
    return Object.keys(MAIL_TEMPLATES)
      .filter(isMailTemplateKey)
      .filter((key) => !ACCOUNT_TEMPLATES.includes(key))
      .map((key) => ({
        key,
        label: MAIL_TEMPLATES[key].label,
        variables: variablesOf(key),
        custom: custom.has(key),
      }));
  }

  async template(eventId: string, name: string, db: DbOrTx = this.db): Promise<AnnouncementEmailTemplate> {
    const key = editable(name);
    const [row] = await db
      .select({ eventId: emailTemplates.eventId, subject: emailTemplates.subject, body: emailTemplates.body })
      .from(emailTemplates)
      .where(
        and(
          eq(emailTemplates.key, key),
          or(eq(emailTemplates.eventId, eventId), isNull(emailTemplates.eventId)),
        ),
      )
      .orderBy(sql`${emailTemplates.eventId} nulls last`)
      .limit(1);
    const { subject, body } = row ?? MAIL_TEMPLATES[key];
    return { subject, body, custom: row?.eventId === eventId };
  }

  async saveTemplate(actor: Actor, event: EventContext, name: string, raw: AnnouncementEmailTemplateInput) {
    const key = editable(name);
    const input = parseTemplate(key, raw);
    return this.db.transaction(async (tx): Promise<AnnouncementEmailTemplate> => {
      await lockEventForWrite(tx, event.id);
      const values = { ...input, updatedBy: actor.userId };
      const [row] = await tx
        .insert(emailTemplates)
        .values({ ...values, eventId: event.id, key })
        .onConflictDoUpdate({ target: [emailTemplates.eventId, emailTemplates.key], set: values })
        .returning({ id: emailTemplates.id });
      if (!row) throw new Error('E-posta şablonu kaydedilemedi');
      await this.audit.record(tx, actor, {
        action: 'email_template.updated',
        entityType: 'email_template',
        entityId: row.id,
        eventId: event.id,
        details: { key },
      });
      return { ...input, custom: true };
    });
  }

  async resetTemplate(actor: Actor, event: EventContext, name: string) {
    const key = editable(name);
    return this.db.transaction(async (tx) => {
      await lockEventForWrite(tx, event.id);
      const [row] = await tx
        .delete(emailTemplates)
        .where(and(eq(emailTemplates.eventId, event.id), eq(emailTemplates.key, key)))
        .returning({ id: emailTemplates.id });
      if (row)
        await this.audit.record(tx, actor, {
          action: 'email_template.reset',
          entityType: 'email_template',
          entityId: row.id,
          eventId: event.id,
          details: { key },
        });
      return this.template(event.id, key, tx);
    });
  }

  async deliveries(eventId: string, query: EmailDeliveriesQuery): Promise<Page<EmailDeliveryView>> {
    const where = and(
      eq(emailDeliveries.eventId, eventId),
      query.status ? eq(emailDeliveries.status, query.status) : undefined,
    );
    const rows = await this.db
      .select({
        id: emailDeliveries.id,
        templateKey: emailDeliveries.templateKey,
        // Başvuru sahibinin hesabında ad henüz olmayabilir; e-postaya yazılan ad o zaman kayıttadır.
        recipient: sql<string>`coalesce(nullif(${users.name}, ''), ${emailDeliveries.data} ->> 'name', '')`,
        toEmail: emailDeliveries.toEmail,
        status: emailDeliveries.status,
        attempts: emailDeliveries.attempts,
        lastError: emailDeliveries.lastError,
        createdAt: emailDeliveries.createdAt,
        acceptedAt: emailDeliveries.acceptedAt,
      })
      .from(emailDeliveries)
      .leftJoin(users, eq(users.id, emailDeliveries.userId))
      .where(where)
      .orderBy(desc(emailDeliveries.createdAt), desc(emailDeliveries.id))
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize);
    const [total] = await this.db.select({ value: count() }).from(emailDeliveries).where(where);
    return {
      items: rows.map(({ templateKey, createdAt, acceptedAt, ...row }) => ({
        ...row,
        label: isMailTemplateKey(templateKey) ? MAIL_TEMPLATES[templateKey].label : templateKey,
        createdAt: createdAt.toISOString(),
        acceptedAt: acceptedAt?.toISOString() ?? null,
        canResend: canResend(row.status, templateKey),
      })),
      page: query.page,
      pageSize: query.pageSize,
      total: total?.value ?? 0,
    };
  }

  async resend(actor: Actor, event: EventContext, id: string) {
    await this.db.transaction(async (tx) => {
      await lockEventForWrite(tx, event.id);
      const [row] = await tx
        .select({ status: emailDeliveries.status, templateKey: emailDeliveries.templateKey })
        .from(emailDeliveries)
        .where(and(eq(emailDeliveries.id, id), eq(emailDeliveries.eventId, event.id)))
        .for('update');
      if (!row) throw notFound('E-posta');
      if (INVITATIONS.includes(row.templateKey))
        throw invalidState('Davet e-postası Kabul ve davet ekranından yeniden gönderilir.');
      if (!canResend(row.status, row.templateKey))
        throw invalidState('Yalnızca gönderilemeyen ya da sonucu belirsiz e-posta yeniden gönderilebilir.');
      await this.mail.requeue(tx, id);
      await this.audit.record(tx, actor, {
        action: 'email.requeued',
        entityType: 'email_delivery',
        entityId: id,
        eventId: event.id,
        details: { template: row.templateKey, previous: row.status },
      });
    });
  }
}

const canResend = (status: string, templateKey: string) =>
  (status === 'failed' || status === 'uncertain') && !INVITATIONS.includes(templateKey);

function editable(name: string): MailTemplateKey {
  if (!isMailTemplateKey(name) || ACCOUNT_TEMPLATES.includes(name)) throw notFound('E-posta şablonu');
  return name;
}

function parseTemplate(key: MailTemplateKey, raw: AnnouncementEmailTemplateInput) {
  const variables = variablesOf(key);
  const parsed = emailTemplateSchema(variables).safeParse(raw);
  const fields: Record<string, string[]> = parsed.success ? {} : z.flattenError(parsed.error).fieldErrors;
  const missing = LINKS.filter(
    (name) => variables.includes(name) && !new RegExp(`\\{\\{[ \\t]*${name}[ \\t]*\\}\\}`).test(raw.body),
  );
  // Duyurunun bağlantısı isteğe bağlıdır: duyurunun kendisi zaten e-postanın içindedir.
  if (!fields.body && key !== 'announcement' && missing.length > 0)
    fields.body = [`Metinde şu bağlantı kalmalı: {{ ${missing[0]} }}`];
  if (!parsed.success || Object.keys(fields).length > 0)
    throw new AppError('VALIDATION_FAILED', 'Şablonu kontrol et.', fields);
  return parsed.data;
}
