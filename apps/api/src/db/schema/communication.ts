import { CERTIFICATE_KINDS, CERTIFICATE_STATUSES, EMAIL_STATUSES, EVENT_ROLES } from '@gamejam/shared';
import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  smallint,
  text,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { events, files } from './events.js';
import { createdAt, oneOf, pk, sameEvent, ts, updatedAt } from './helpers.js';
import { users } from './identity.js';
import { awards } from './jam.js';

/** Panelden düzenlenen e-posta şablonları. event_id boşsa genel şablondur; etkinlik kendi sürümüyle ezebilir. */
export const emailTemplates = pgTable(
  'email_templates',
  {
    id: pk(),
    eventId: uuid().references(() => events.id),
    key: text().notNull(),
    subject: text().notNull(),
    body: text().notNull(),
    updatedBy: uuid().references(() => users.id),
    updatedAt: updatedAt(),
  },
  (t) => [unique('email_templates_event_key_key').on(t.eventId, t.key).nullsNotDistinct()],
);

/**
 * Gönderilecek e-postalar (outbox). İş kaydıyla aynı transaction'da yazılır: SMTP çökse de kabul kaydı durur.
 * dedupe_key aynı e-postanın iki kez oluşmasını engeller.
 * data içine jeton/parola yazılmaz; bağlantı jetonu gönderim anında worker'da üretilir.
 */
export const emailDeliveries = pgTable(
  'email_deliveries',
  {
    id: pk(),
    eventId: uuid().references(() => events.id),
    userId: uuid().references(() => users.id),
    dedupeKey: text().notNull().unique(),
    templateKey: text().notNull(),
    toEmail: text().notNull(),
    data: jsonb().$type<Record<string, string | number>>().notNull().default({}),
    status: text({ enum: EMAIL_STATUSES }).notNull().default('queued'),
    attempts: smallint().notNull().default(0),
    lastError: text(),
    acceptedAt: ts(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('email_deliveries_event_status_idx').on(t.eventId, t.status),
    index('email_deliveries_user_idx').on(t.userId),
    oneOf('email_deliveries_status_check', t.status, EMAIL_STATUSES),
  ],
);

export const announcements = pgTable(
  'announcements',
  {
    id: pk(),
    eventId: uuid()
      .notNull()
      .references(() => events.id),
    title: text().notNull(),
    body: text().notNull(),
    targetRoles: text({ enum: EVENT_ROLES }).array().notNull(),
    isPublic: boolean().notNull().default(false),
    sendEmail: boolean().notNull().default(false),
    publishAt: ts().notNull(),
    /** Alıcılara dağıtımın yapıldığı an; iş iki kez çalışsa da dağıtım bir kez olur. */
    dispatchedAt: ts(),
    createdBy: uuid()
      .notNull()
      .references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [index('announcements_event_publish_idx').on(t.eventId, t.publishAt)],
);

export const notifications = pgTable(
  'notifications',
  {
    id: pk(),
    userId: uuid()
      .notNull()
      .references(() => users.id),
    eventId: uuid().references(() => events.id),
    dedupeKey: text().notNull(),
    title: text().notNull(),
    body: text().notNull().default(''),
    link: text(),
    readAt: ts(),
    createdAt: createdAt(),
  },
  (t) => [
    unique('notifications_user_dedupe_key').on(t.userId, t.dedupeKey),
    index('notifications_user_unread_idx')
      .on(t.userId, t.createdAt)
      .where(sql`read_at is null`),
    // Bildirim bağlantısı yalnızca site içine gidebilir.
    check('notifications_link_check', sql`${t.link} is null or ${t.link} ~ '^/[^/]'`),
  ],
);

export const certificateTemplates = pgTable(
  'certificate_templates',
  {
    id: pk(),
    eventId: uuid()
      .notNull()
      .references(() => events.id),
    kind: text({ enum: CERTIFICATE_KINDS }).notNull(),
    version: integer().notNull(),
    title: text().notNull(),
    body: text().notNull(),
    minAttendance: smallint(),
    createdAt: createdAt(),
  },
  (t) => [
    unique('certificate_templates_event_kind_version_key').on(t.eventId, t.kind, t.version),
    unique('certificate_templates_event_id_key').on(t.eventId, t.id),
    oneOf('certificate_templates_kind_check', t.kind, CERTIFICATE_KINDS),
  ],
);

/** Belge. Üretim işi tekrar çalışsa da aynı kişiye aynı belge ikinci kez çıkmaz. */
export const certificates = pgTable(
  'certificates',
  {
    id: pk(),
    serialNo: text().notNull().unique(),
    eventId: uuid().notNull(),
    templateId: uuid().notNull(),
    userId: uuid()
      .notNull()
      .references(() => users.id),
    kind: text({ enum: CERTIFICATE_KINDS }).notNull(),
    awardId: uuid(),
    /** Belge üzerindeki ad o anki haliyle saklanır; profil değişse de belge değişmez. */
    holderName: text().notNull(),
    fileId: uuid(),
    status: text({ enum: CERTIFICATE_STATUSES }).notNull().default('valid'),
    revokedReason: text(),
    revokedBy: uuid().references(() => users.id),
    revokedAt: ts(),
    issuedAt: createdAt(),
  },
  (t) => [
    sameEvent('certificates_template_fk', t, t.templateId, certificateTemplates),
    sameEvent('certificates_award_fk', t, t.awardId, awards),
    sameEvent('certificates_file_fk', t, t.fileId, files),
    unique('certificates_unique_key').on(t.eventId, t.userId, t.kind, t.awardId).nullsNotDistinct(),
    index('certificates_user_idx').on(t.userId),
    oneOf('certificates_kind_check', t.kind, CERTIFICATE_KINDS),
    oneOf('certificates_status_check', t.status, CERTIFICATE_STATUSES),
    check(
      'certificates_revoked_check',
      sql`${t.status} = 'valid' or (${t.revokedAt} is not null and ${t.revokedReason} is not null)`,
    ),
  ],
);

/** Arşiv yayını: yalnızca izinli alanlardan üretilen, kişisel veri içermeyen sabit kopya. */
export const eventArchives = pgTable(
  'event_archives',
  {
    id: pk(),
    eventId: uuid()
      .notNull()
      .references(() => events.id),
    version: integer().notNull(),
    snapshot: jsonb().notNull(),
    createdBy: uuid()
      .notNull()
      .references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [unique('event_archives_event_version_key').on(t.eventId, t.version)],
);
