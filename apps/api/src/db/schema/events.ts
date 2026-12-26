import {
  CATEGORIES,
  EVENT_ROLES,
  EVENT_STAGES,
  EVENT_STATUSES,
  FILE_AREAS,
  FILE_PURPOSES,
  FILE_STATUSES,
  MAX_GAME_BUILD_MB,
  SPONSOR_SUPPORT_KINDS,
  type ThemeTokens,
} from '@gamejam/shared';
import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  smallint,
  text,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { createdAt, oneOf, pk, sameEvent, ts, updatedAt } from './helpers.js';
import { users } from './identity.js';

export const events = pgTable(
  'events',
  {
    id: pk(),
    slug: text().notNull().unique(),
    name: text().notNull(),
    year: smallint().notNull(),
    description: text().notNull().default(''),
    location: text().notNull().default(''),
    contactEmail: text(),
    rules: text().notNull().default(''),
    status: text({ enum: EVENT_STATUSES }).notNull().default('draft'),
    publishedAt: ts(),
    archivedAt: ts(),
    createdBy: uuid().references(() => users.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('events_status_year_idx').on(t.status, t.year),
    oneOf('events_status_check', t.status, EVENT_STATUSES),
    check('events_year_check', sql`${t.year} between 2020 and 2100`),
  ],
);

/** Aşama tarihleri. Son tarih kontrolü yapan işlemler bu satırı kilitler (FOR UPDATE / FOR SHARE). */
export const eventStages = pgTable(
  'event_stages',
  {
    eventId: uuid()
      .notNull()
      .references(() => events.id),
    stage: text({ enum: EVENT_STAGES }).notNull(),
    startsAt: ts().notNull(),
    endsAt: ts().notNull(),
    updatedAt: updatedAt(),
  },
  (t) => [
    primaryKey({ columns: [t.eventId, t.stage] }),
    oneOf('event_stages_stage_check', t.stage, EVENT_STAGES),
    check('event_stages_range_check', sql`${t.startsAt} < ${t.endsAt}`),
  ],
);

/** Kişinin etkinlikteki rolleri. Yetki her istekte buradan okunur, oturuma yazılmaz. */
export const eventRoles = pgTable(
  'event_roles',
  {
    id: pk(),
    eventId: uuid()
      .notNull()
      .references(() => events.id),
    userId: uuid()
      .notNull()
      .references(() => users.id),
    role: text({ enum: EVENT_ROLES }).notNull(),
    grantedBy: uuid().references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    unique('event_roles_event_id_key').on(t.eventId, t.id),
    unique('event_roles_user_event_role_key').on(t.userId, t.eventId, t.role),
    index('event_roles_event_role_idx').on(t.eventId, t.role),
    oneOf('event_roles_role_check', t.role, EVENT_ROLES),
  ],
);

/** Kategori kontenjanı. occupied = onaylayanlar + geçerli davetler; veritabanı kapasiteyi aşmasına izin vermez. */
export const categoryQuotas = pgTable(
  'category_quotas',
  {
    eventId: uuid()
      .notNull()
      .references(() => events.id),
    category: text({ enum: CATEGORIES }).notNull(),
    capacity: integer().notNull(),
    waitlistCapacity: integer().notNull().default(0),
    occupied: integer().notNull().default(0),
    updatedAt: updatedAt(),
  },
  (t) => [
    primaryKey({ columns: [t.eventId, t.category] }),
    oneOf('category_quotas_category_check', t.category, CATEGORIES),
    check('category_quotas_occupied_check', sql`${t.occupied} >= 0 and ${t.occupied} <= ${t.capacity}`),
    check('category_quotas_capacity_check', sql`${t.capacity} >= 0 and ${t.waitlistCapacity} >= 0`),
  ],
);

/** Yüklenen bütün dosyaların kaydı. Dosya, taraması 'clean' olmadan hiçbir yerden sunulmaz. */
export const files = pgTable(
  'files',
  {
    id: pk(),
    eventId: uuid()
      .notNull()
      .references(() => events.id),
    ownerId: uuid()
      .notNull()
      .references(() => users.id),
    purpose: text({ enum: FILE_PURPOSES }).notNull(),
    area: text({ enum: FILE_AREAS }).notNull(),
    status: text({ enum: FILE_STATUSES }).notNull().default('quarantined'),
    originalName: text().notNull(),
    storageKey: text().notNull().unique(),
    mimeType: text().notNull(),
    sizeBytes: bigint({ mode: 'number' }).notNull(),
    sha256: text().notNull(),
    /** Dosyanın sunucuya tamamen ulaştığı an; son tarihle bu an karşılaştırılır. */
    receivedAt: ts().notNull(),
    scannedAt: ts(),
    scanDetail: text(),
    deletedAt: ts(),
    createdAt: createdAt(),
  },
  (t) => [
    unique('files_event_id_key').on(t.eventId, t.id),
    index('files_owner_idx').on(t.ownerId),
    index('files_pending_idx')
      .on(t.createdAt)
      .where(sql`status in ('quarantined', 'scan_failed')`),
    oneOf('files_purpose_check', t.purpose, FILE_PURPOSES),
    oneOf('files_area_check', t.area, FILE_AREAS),
    oneOf('files_status_check', t.status, FILE_STATUSES),
    check('files_size_check', sql`${t.sizeBytes} > 0`),
  ],
);

/** Görsel tema sürümleri. Satır değiştirilemez (tetikleyici korur): eski etkinlik eski görünümünü korur. */
export const themeVersions = pgTable(
  'theme_versions',
  {
    id: pk(),
    eventId: uuid()
      .notNull()
      .references(() => events.id),
    version: integer().notNull(),
    tokens: jsonb().$type<ThemeTokens>().notNull(),
    logoFileId: uuid(),
    coverFileId: uuid(),
    backgroundFileId: uuid(),
    createdBy: uuid().references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    unique('theme_versions_event_version_key').on(t.eventId, t.version),
    unique('theme_versions_event_id_key').on(t.eventId, t.id),
    sameEvent('theme_versions_logo_fk', t, t.logoFileId, files),
    sameEvent('theme_versions_cover_fk', t, t.coverFileId, files),
    sameEvent('theme_versions_background_fk', t, t.backgroundFileId, files),
  ],
);

/** Etkinliğin panelden değişen bütün kuralları. Hiçbiri kodda sabit değildir (yönerge §20). */
export const eventSettings = pgTable(
  'event_settings',
  {
    eventId: uuid()
      .primaryKey()
      .references(() => events.id),
    activeThemeVersionId: uuid(),

    // Başvuru
    allowedEmailDomains: text()
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),

    // Seçim
    evaluatorsPerApplication: smallint().notNull().default(2),
    scoreThreshold: smallint().notNull().default(0),
    scoreGapAlert: smallint().notNull().default(30),
    priorityClassYears: smallint()
      .array()
      .notNull()
      .default(sql`'{2,3}'::smallint[]`),
    priorityClassPoints: smallint().notNull().default(5),
    previousRejectionPoints: smallint().notNull().default(5),
    tieBreakers: text()
      .array()
      .notNull()
      .default(sql`'{priority,gpa,submitted_at}'::text[]`),
    selectionResultsAt: ts(),
    showWaitlistRank: boolean().notNull().default(false),

    // Davet
    invitationHours: smallint().notNull().default(72),
    minResponseHours: smallint().notNull().default(24),
    autoInviteWaitlist: boolean().notNull().default(true),
    lastWaitlistInviteAt: ts(),
    lastResponseAt: ts(),

    // Yoklama
    attendanceThreshold: smallint().notNull().default(70),
    lateCountsAsPercent: smallint().notNull().default(50),
    excusedLeavesDenominator: boolean().notNull().default(true),

    // Yaratıcı girdi ve takım
    creativeInputDeadline: ts(),
    teamCount: smallint().notNull().default(8),
    programmersPerTeam: smallint().notNull().default(2),
    designersPerTeam: smallint().notNull().default(1),

    // Jüri ve oylama
    juryResultsAt: ts(),
    votingStartsAt: ts(),
    votingEndsAt: ts(),

    // Dosya kotaları
    userStorageLimitBytes: bigint({ mode: 'number' }).notNull().default(524_288_000),
    eventStorageLimitBytes: bigint({ mode: 'number' }).notNull().default(10_737_418_240),
    maxGameBuildBytes: bigint({ mode: 'number' })
      .notNull()
      .default(MAX_GAME_BUILD_MB * 1024 * 1024),

    updatedAt: updatedAt(),
  },
  (t) => [
    sameEvent('event_settings_theme_fk', t, t.activeThemeVersionId, themeVersions),
    check(
      'event_settings_percent_check',
      sql`${t.attendanceThreshold} between 0 and 100 and ${t.lateCountsAsPercent} between 0 and 100 and ${t.scoreThreshold} between 0 and 100`,
    ),
    check(
      'event_settings_positive_check',
      sql`${t.evaluatorsPerApplication} >= 1 and ${t.invitationHours} >= 1 and ${t.minResponseHours} >= 1 and ${t.priorityClassPoints} >= 0 and ${t.previousRejectionPoints} >= 0`,
    ),
    check(
      'event_settings_team_check',
      sql`${t.teamCount} >= 1 and ${t.programmersPerTeam} >= 0 and ${t.designersPerTeam} >= 0 and ${t.programmersPerTeam} + ${t.designersPerTeam} >= 1`,
    ),
    check(
      'event_settings_waitlist_dates_check',
      sql`${t.lastWaitlistInviteAt} is null or ${t.lastResponseAt} is null or ${t.lastWaitlistInviteAt} < ${t.lastResponseAt}`,
    ),
    check(
      'event_settings_voting_check',
      sql`${t.votingStartsAt} is null or ${t.votingEndsAt} is null or ${t.votingStartsAt} < ${t.votingEndsAt}`,
    ),
  ],
);

/** Kullanılan alan. Yükleme başlamadan koşullu UPDATE ile ayrılır; aynı anda iki yükleme kotayı aşamaz. */
export const storageUsage = pgTable(
  'storage_usage',
  {
    eventId: uuid()
      .notNull()
      .references(() => events.id),
    userId: uuid()
      .notNull()
      .references(() => users.id),
    usedBytes: bigint({ mode: 'number' }).notNull().default(0),
  },
  (t) => [
    primaryKey({ columns: [t.eventId, t.userId] }),
    check('storage_usage_check', sql`${t.usedBytes} >= 0`),
  ],
);

export const faqs = pgTable(
  'faqs',
  {
    id: pk(),
    eventId: uuid()
      .notNull()
      .references(() => events.id),
    question: text().notNull(),
    answer: text().notNull(),
    position: integer().notNull().default(0),
  },
  (t) => [index('faqs_event_idx').on(t.eventId, t.position)],
);

export const sponsors = pgTable(
  'sponsors',
  {
    id: pk(),
    eventId: uuid()
      .notNull()
      .references(() => events.id),
    name: text().notNull(),
    tier: text().notNull().default(''),
    websiteUrl: text(),
    logoFileId: uuid(),
    supportKind: text({ enum: SPONSOR_SUPPORT_KINDS }).notNull().default('in_kind'),
    /** Para her yerde kuruş olarak tam sayı tutulur: ondalık yuvarlama hatası olmaz. */
    amountKurus: bigint({ mode: 'number' }),
    supportNote: text().notNull().default(''),
    position: integer().notNull().default(0),
  },
  (t) => [
    index('sponsors_event_idx').on(t.eventId, t.position),
    sameEvent('sponsors_logo_fk', t, t.logoFileId, files),
    oneOf('sponsors_support_kind_check', t.supportKind, SPONSOR_SUPPORT_KINDS),
    check('sponsors_amount_check', sql`${t.amountKurus} is null or ${t.amountKurus} >= 0`),
  ],
);
