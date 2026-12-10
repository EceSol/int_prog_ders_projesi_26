import {
  ATTENDANCE_METHODS,
  ATTENDANCE_STATUSES,
  EARNING_STATUSES,
  MATERIAL_KINDS,
  TRAINING_STAFF_ROLES,
  TRAINING_STATUSES,
} from '@gamejam/shared';
import { sql } from 'drizzle-orm';
import { bigint, check, index, integer, pgTable, smallint, text, unique, uuid } from 'drizzle-orm/pg-core';
import { participants } from './applications.js';
import { events, files } from './events.js';
import { createdAt, oneOf, pk, sameEvent, ts, updatedAt } from './helpers.js';
import { users } from './identity.js';

export const trainings = pgTable(
  'trainings',
  {
    id: pk(),
    eventId: uuid()
      .notNull()
      .references(() => events.id),
    title: text().notNull(),
    description: text().notNull().default(''),
    location: text().notNull().default(''),
    startsAt: ts().notNull(),
    endsAt: ts().notNull(),
    status: text({ enum: TRAINING_STATUSES }).notNull().default('planned'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique('trainings_event_id_key').on(t.eventId, t.id),
    index('trainings_event_start_idx').on(t.eventId, t.startsAt),
    oneOf('trainings_status_check', t.status, TRAINING_STATUSES),
    check('trainings_range_check', sql`${t.startsAt} < ${t.endsAt}`),
  ],
);

export const trainingStaff = pgTable(
  'training_staff',
  {
    id: pk(),
    eventId: uuid().notNull(),
    trainingId: uuid().notNull(),
    userId: uuid()
      .notNull()
      .references(() => users.id),
    role: text({ enum: TRAINING_STAFF_ROLES }).notNull(),
  },
  (t) => [
    sameEvent('training_staff_training_fk', t, t.trainingId, trainings),
    unique('training_staff_training_user_key').on(t.trainingId, t.userId),
    unique('training_staff_event_id_key').on(t.eventId, t.id),
    index('training_staff_user_idx').on(t.userId),
    oneOf('training_staff_role_check', t.role, TRAINING_STAFF_ROLES),
  ],
);

export const trainingMaterials = pgTable(
  'training_materials',
  {
    id: pk(),
    eventId: uuid().notNull(),
    trainingId: uuid().notNull(),
    kind: text({ enum: MATERIAL_KINDS }).notNull(),
    title: text().notNull(),
    body: text(),
    url: text(),
    fileId: uuid(),
    uploadedBy: uuid()
      .notNull()
      .references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    sameEvent('training_materials_training_fk', t, t.trainingId, trainings),
    sameEvent('training_materials_file_fk', t, t.fileId, files),
    index('training_materials_training_idx').on(t.trainingId),
    oneOf('training_materials_kind_check', t.kind, MATERIAL_KINDS),
    // Materyal ya metin ya bağlantı ya da dosyadır; tam olarak biri.
    check('training_materials_content_check', sql`num_nonnulls(${t.body}, ${t.url}, ${t.fileId}) = 1`),
  ],
);

export const trainingQuestions = pgTable(
  'training_questions',
  {
    id: pk(),
    eventId: uuid().notNull(),
    trainingId: uuid().notNull(),
    authorId: uuid()
      .notNull()
      .references(() => users.id),
    body: text().notNull(),
    answer: text(),
    answeredBy: uuid().references(() => users.id),
    answeredAt: ts(),
    createdAt: createdAt(),
  },
  (t) => [
    sameEvent('training_questions_training_fk', t, t.trainingId, trainings),
    index('training_questions_training_idx').on(t.trainingId, t.createdAt),
  ],
);

export const trainingFeedback = pgTable(
  'training_feedback',
  {
    id: pk(),
    eventId: uuid().notNull(),
    trainingId: uuid().notNull(),
    participantId: uuid().notNull(),
    rating: smallint().notNull(),
    comment: text().notNull().default(''),
    createdAt: createdAt(),
  },
  (t) => [
    sameEvent('training_feedback_training_fk', t, t.trainingId, trainings),
    sameEvent('training_feedback_participant_fk', t, t.participantId, participants),
    unique('training_feedback_unique_key').on(t.trainingId, t.participantId),
    check('training_feedback_rating_check', sql`${t.rating} between 1 and 5`),
  ],
);

/**
 * Ücret tarifeleri. Öncelik: kişi + eğitim > kişi > eğitim > rol.
 * Tarife değiştirilmez; yenisi eklenir, eskisi retired_at ile kapanır.
 */
export const rateCards = pgTable(
  'rate_cards',
  {
    id: pk(),
    eventId: uuid()
      .notNull()
      .references(() => events.id),
    role: text({ enum: TRAINING_STAFF_ROLES }).notNull(),
    userId: uuid().references(() => users.id),
    trainingId: uuid(),
    hourlyRateKurus: bigint({ mode: 'number' }).notNull(),
    createdBy: uuid()
      .notNull()
      .references(() => users.id),
    createdAt: createdAt(),
    retiredAt: ts(),
  },
  (t) => [
    sameEvent('rate_cards_training_fk', t, t.trainingId, trainings),
    index('rate_cards_lookup_idx').on(t.eventId, t.role),
    oneOf('rate_cards_role_check', t.role, TRAINING_STAFF_ROLES),
    check('rate_cards_amount_check', sql`${t.hourlyRateKurus} >= 0`),
  ],
);

/** Hakediş. Onay anındaki tarife satırın içine kopyalanır; tarife sonra değişse de tutar değişmez. */
export const earnings = pgTable(
  'earnings',
  {
    id: pk(),
    eventId: uuid().notNull(),
    trainingStaffId: uuid().notNull().unique(),
    userId: uuid()
      .notNull()
      .references(() => users.id),
    plannedMinutes: integer().notNull(),
    actualMinutes: integer(),
    approvedMinutes: integer(),
    hourlyRateKurus: bigint({ mode: 'number' }),
    amountKurus: bigint({ mode: 'number' }),
    status: text({ enum: EARNING_STATUSES }).notNull().default('pending'),
    approvedBy: uuid().references(() => users.id),
    approvedAt: ts(),
    paidAt: ts(),
    paymentNote: text(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    sameEvent('earnings_training_staff_fk', t, t.trainingStaffId, trainingStaff),
    unique('earnings_event_id_key').on(t.eventId, t.id),
    index('earnings_user_idx').on(t.userId, t.eventId),
    oneOf('earnings_status_check', t.status, EARNING_STATUSES),
    check(
      'earnings_approved_check',
      sql`${t.status} = 'pending' or num_nulls(${t.approvedMinutes}, ${t.hourlyRateKurus}, ${t.amountKurus}, ${t.approvedBy}, ${t.approvedAt}) = 0`,
    ),
    check('earnings_paid_check', sql`${t.status} <> 'paid' or ${t.paidAt} is not null`),
    check(
      'earnings_minutes_check',
      sql`${t.plannedMinutes} >= 0 and coalesce(${t.actualMinutes}, 0) >= 0 and coalesce(${t.approvedMinutes}, 0) >= 0`,
    ),
  ],
);

/** Onaylı hakedişin düzeltmesi: eski satır silinmez, fark ayrı satır olarak eklenir. */
export const earningAdjustments = pgTable(
  'earning_adjustments',
  {
    id: pk(),
    eventId: uuid().notNull(),
    earningId: uuid().notNull(),
    previousMinutes: integer().notNull(),
    newMinutes: integer().notNull(),
    deltaKurus: bigint({ mode: 'number' }).notNull(),
    reason: text().notNull(),
    createdBy: uuid()
      .notNull()
      .references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    sameEvent('earning_adjustments_earning_fk', t, t.earningId, earnings),
    index('earning_adjustments_earning_idx').on(t.earningId, t.createdAt),
  ],
);

export const attendanceSessions = pgTable(
  'attendance_sessions',
  {
    id: pk(),
    eventId: uuid().notNull(),
    trainingId: uuid().notNull(),
    title: text().notNull(),
    startsAt: ts().notNull(),
    endsAt: ts().notNull(),
    lateAfterMinutes: smallint().notNull().default(10),
    /** QR jetonu kısa aralıkla değişir; bu süre bitince hiçbir jeton kabul edilmez. */
    qrOpenUntil: ts(),
    qrRotationSeconds: smallint().notNull().default(30),
    createdAt: createdAt(),
  },
  (t) => [
    sameEvent('attendance_sessions_training_fk', t, t.trainingId, trainings),
    unique('attendance_sessions_event_id_key').on(t.eventId, t.id),
    index('attendance_sessions_event_idx').on(t.eventId, t.startsAt),
    check('attendance_sessions_range_check', sql`${t.startsAt} < ${t.endsAt}`),
    check('attendance_sessions_rotation_check', sql`${t.qrRotationSeconds} between 10 and 120`),
  ],
);

/** QR ve elle alınan yoklama aynı tabloda: kişi başına oturumda tek kayıt olabilir. */
export const attendanceRecords = pgTable(
  'attendance_records',
  {
    id: pk(),
    eventId: uuid().notNull(),
    sessionId: uuid().notNull(),
    participantId: uuid().notNull(),
    status: text({ enum: ATTENDANCE_STATUSES }).notNull(),
    method: text({ enum: ATTENDANCE_METHODS }).notNull(),
    note: text().notNull().default(''),
    recordedBy: uuid()
      .notNull()
      .references(() => users.id),
    recordedAt: createdAt(),
  },
  (t) => [
    sameEvent('attendance_records_session_fk', t, t.sessionId, attendanceSessions),
    sameEvent('attendance_records_participant_fk', t, t.participantId, participants),
    unique('attendance_records_session_participant_key').on(t.sessionId, t.participantId),
    unique('attendance_records_event_id_key').on(t.eventId, t.id),
    index('attendance_records_participant_idx').on(t.participantId),
    oneOf('attendance_records_status_check', t.status, ATTENDANCE_STATUSES),
    oneOf('attendance_records_method_check', t.method, ATTENDANCE_METHODS),
  ],
);

export const attendanceChanges = pgTable(
  'attendance_changes',
  {
    id: pk(),
    eventId: uuid().notNull(),
    recordId: uuid().notNull(),
    fromStatus: text({ enum: ATTENDANCE_STATUSES }).notNull(),
    toStatus: text({ enum: ATTENDANCE_STATUSES }).notNull(),
    reason: text().notNull(),
    changedBy: uuid()
      .notNull()
      .references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    sameEvent('attendance_changes_record_fk', t, t.recordId, attendanceRecords),
    index('attendance_changes_record_idx').on(t.recordId, t.createdAt),
  ],
);
