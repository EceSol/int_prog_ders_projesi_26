import {
  APPLICATION_STATUSES,
  CATEGORIES,
  FORM_FIELD_TYPES,
  INVITATION_STATUSES,
  PARTICIPANT_STATUSES,
} from '@gamejam/shared';
import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  smallint,
  text,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { events, files } from './events.js';
import { createdAt, oneOf, pk, sameEvent, ts, updatedAt } from './helpers.js';
import { users } from './identity.js';

export const faculties = pgTable('faculties', {
  id: pk(),
  name: text().notNull().unique(),
  isActive: boolean().notNull().default(true),
});

export const departments = pgTable(
  'departments',
  {
    id: pk(),
    facultyId: uuid()
      .notNull()
      .references(() => faculties.id),
    name: text().notNull(),
    isActive: boolean().notNull().default(true),
  },
  (t) => [
    unique('departments_faculty_name_key').on(t.facultyId, t.name),
    unique('departments_faculty_id_key').on(t.facultyId, t.id),
  ],
);

/** Başvuru formunun etkinliğe özel ek alanları. Form sürümlüdür; başvuru doldurduğu sürüme bağlı kalır. */
export const formVersions = pgTable(
  'form_versions',
  {
    id: pk(),
    eventId: uuid()
      .notNull()
      .references(() => events.id),
    version: integer().notNull(),
    isActive: boolean().notNull().default(false),
    createdBy: uuid().references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    unique('form_versions_event_version_key').on(t.eventId, t.version),
    unique('form_versions_event_id_key').on(t.eventId, t.id),
    uniqueIndex('form_versions_one_active_key')
      .on(t.eventId)
      .where(sql`is_active`),
  ],
);

export const formFields = pgTable(
  'form_fields',
  {
    id: pk(),
    eventId: uuid().notNull(),
    formVersionId: uuid().notNull(),
    key: text().notNull(),
    label: text().notNull(),
    helpText: text().notNull().default(''),
    type: text({ enum: FORM_FIELD_TYPES }).notNull(),
    required: boolean().notNull().default(false),
    options: jsonb().$type<string[]>().notNull().default([]),
    position: integer().notNull().default(0),
  },
  (t) => [
    sameEvent('form_fields_version_fk', t, t.formVersionId, formVersions),
    unique('form_fields_version_key_key').on(t.formVersionId, t.key),
    oneOf('form_fields_type_check', t.type, FORM_FIELD_TYPES),
  ],
);

export const applications = pgTable(
  'applications',
  {
    id: pk(),
    /** Kullanıcıya gösterilen sıra numarası; eşitlikte son çare sıralama ölçütü. */
    number: integer().notNull().generatedAlwaysAsIdentity(),
    eventId: uuid()
      .notNull()
      .references(() => events.id),
    applicantId: uuid()
      .notNull()
      .references(() => users.id),
    status: text({ enum: APPLICATION_STATUSES }).notNull().default('draft'),
    category: text({ enum: CATEGORIES }),

    fullName: text(),
    /** Normalize edilmiş öğrenci numarası; yıllar arası eşleşme (önceki ret) bunun üzerinden. */
    studentNo: text(),
    phone: text(),
    email: text().notNull(),
    facultyId: uuid(),
    departmentId: uuid(),
    classYear: smallint(),
    gpa: numeric({ precision: 3, scale: 2, mode: 'number' }),
    transcriptFileId: uuid(),

    githubUsername: text(),
    portfolioUrl: text(),
    experience: text(),
    technologies: text()
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    motivation: text(),

    formVersionId: uuid(),
    extraAnswers: jsonb().$type<Record<string, unknown>>().notNull().default({}),

    /** KVKK aydınlatma metninin onaylanan sürümü ve zamanı. */
    consentVersion: text(),
    consentAt: ts(),

    /** Öğrenci durumu onayı belirli bir belgeye bağlıdır; belge değişirse onay düşer. */
    studentVerifiedAt: ts(),
    studentVerifiedBy: uuid().references(() => users.id),
    verifiedFileId: uuid(),

    submittedAt: ts(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    // Mükerrer başvuru: iki istek aynı anda gelse bile ikincisini veritabanı durdurur.
    unique('applications_event_applicant_key').on(t.eventId, t.applicantId),
    unique('applications_event_student_no_key').on(t.eventId, t.studentNo),
    unique('applications_event_id_key').on(t.eventId, t.id),
    index('applications_event_status_idx').on(t.eventId, t.status, t.category),
    index('applications_student_no_idx').on(t.studentNo),
    foreignKey({
      name: 'applications_department_fk',
      columns: [t.facultyId, t.departmentId],
      foreignColumns: [departments.facultyId, departments.id],
    }),
    sameEvent('applications_transcript_fk', t, t.transcriptFileId, files),
    sameEvent('applications_verified_file_fk', t, t.verifiedFileId, files),
    sameEvent('applications_form_version_fk', t, t.formVersionId, formVersions),
    oneOf('applications_status_check', t.status, APPLICATION_STATUSES),
    oneOf('applications_category_check', t.category, CATEGORIES),
    check('applications_gpa_check', sql`${t.gpa} between 0 and 4`),
    check('applications_class_year_check', sql`${t.classYear} between 0 and 6`),
    // Taslak eksik olabilir; gönderilmiş başvuruda zorunlu alanların hepsi dolu olmak zorunda.
    check(
      'applications_complete_check',
      sql`${t.status} in ('draft', 'withdrawn') or num_nulls(${t.category}, ${t.fullName}, ${t.studentNo}, ${t.phone}, ${t.facultyId}, ${t.departmentId}, ${t.classYear}, ${t.gpa}, ${t.transcriptFileId}, ${t.consentAt}, ${t.consentVersion}, ${t.submittedAt}) = 0`,
    ),
    // Değerlendirmeye geçen her başvurunun öğrenci durumu, şu anki belgesiyle onaylanmış olmalı.
    check(
      'applications_verified_check',
      sql`${t.status} in ('draft', 'submitted', 'ineligible', 'withdrawn') or (${t.studentVerifiedAt} is not null and ${t.verifiedFileId} is not null and ${t.verifiedFileId} = ${t.transcriptFileId})`,
    ),
  ],
);

export const applicationStatusHistory = pgTable(
  'application_status_history',
  {
    id: pk(),
    eventId: uuid().notNull(),
    applicationId: uuid().notNull(),
    fromStatus: text({ enum: APPLICATION_STATUSES }),
    toStatus: text({ enum: APPLICATION_STATUSES }).notNull(),
    actorId: uuid().references(() => users.id),
    reason: text(),
    createdAt: createdAt(),
  },
  (t) => [
    sameEvent('application_history_application_fk', t, t.applicationId, applications),
    index('application_history_application_idx').on(t.applicationId, t.createdAt),
  ],
);

/** Okunamayan transkript için tek başvuruya özel, süreli yeniden yükleme izni. */
export const documentRequests = pgTable(
  'document_requests',
  {
    id: pk(),
    eventId: uuid().notNull(),
    applicationId: uuid().notNull(),
    reason: text().notNull(),
    expiresAt: ts().notNull(),
    fulfilledAt: ts(),
    createdBy: uuid()
      .notNull()
      .references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    sameEvent('document_requests_application_fk', t, t.applicationId, applications),
    index('document_requests_application_idx').on(t.applicationId, t.expiresAt),
  ],
);

/** Katılım daveti. Bir başvurunun aynı anda tek geçerli daveti olabilir; eski denemeler saklanır. */
export const invitations = pgTable(
  'invitations',
  {
    id: pk(),
    eventId: uuid().notNull(),
    applicationId: uuid().notNull(),
    attempt: smallint().notNull().default(1),
    status: text({ enum: INVITATION_STATUSES }).notNull().default('pending'),
    /** Onay süresi e-postanın gönderildiği andan başlar; gönderilemeyen davette ikisi de boştur. */
    sentAt: ts(),
    expiresAt: ts(),
    /** Tarih uzatılınca artar; eski hatırlatma işleri kendini geçersiz sayar. */
    deadlineVersion: smallint().notNull().default(1),
    respondedAt: ts(),
    createdAt: createdAt(),
  },
  (t) => [
    sameEvent('invitations_application_fk', t, t.applicationId, applications),
    unique('invitations_application_attempt_key').on(t.applicationId, t.attempt),
    uniqueIndex('invitations_one_pending_key')
      .on(t.applicationId)
      .where(sql`status = 'pending'`),
    index('invitations_expiry_idx')
      .on(t.expiresAt)
      .where(sql`status = 'pending'`),
    oneOf('invitations_status_check', t.status, INVITATION_STATUSES),
  ],
);

/** Daveti onaylayan kişi. event_roles'taki 'participant' rolüyle aynı transaction'da açılır ve kapanır. */
export const participants = pgTable(
  'participants',
  {
    id: pk(),
    eventId: uuid().notNull(),
    userId: uuid()
      .notNull()
      .references(() => users.id),
    applicationId: uuid().notNull().unique(),
    category: text({ enum: CATEGORIES }).notNull(),
    status: text({ enum: PARTICIPANT_STATUSES }).notNull().default('active'),
    confirmedAt: ts().notNull(),
    endedAt: ts(),
  },
  (t) => [
    sameEvent('participants_application_fk', t, t.applicationId, applications),
    unique('participants_event_user_key').on(t.eventId, t.userId),
    unique('participants_event_id_key').on(t.eventId, t.id),
    index('participants_event_status_idx').on(t.eventId, t.status, t.category),
    oneOf('participants_category_check', t.category, CATEGORIES),
    oneOf('participants_status_check', t.status, PARTICIPANT_STATUSES),
  ],
);
