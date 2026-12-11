import {
  ASSIGNMENT_STATUSES,
  CATEGORIES,
  CRITERIA_KINDS,
  CRITERIA_SET_STATUSES,
  SELECTION_LIST_STATUSES,
  SELECTION_OUTCOMES,
} from '@gamejam/shared';
import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  smallint,
  text,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { applications } from './applications.js';
import { events } from './events.js';
import { createdAt, oneOf, pk, sameEvent, ts } from './helpers.js';
import { users } from './identity.js';

/**
 * Puanlama ölçütleri. Aday seçimi ve jüri aynı yapıyı kullanır (kind).
 * İlk puan girilince küme kilitlenir (locked_at); değişiklik yeni sürümle yapılır.
 */
export const criteriaSets = pgTable(
  'criteria_sets',
  {
    id: pk(),
    eventId: uuid()
      .notNull()
      .references(() => events.id),
    kind: text({ enum: CRITERIA_KINDS }).notNull(),
    version: integer().notNull(),
    status: text({ enum: CRITERIA_SET_STATUSES }).notNull().default('draft'),
    lockedAt: ts(),
    createdBy: uuid().references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    unique('criteria_sets_event_kind_version_key').on(t.eventId, t.kind, t.version),
    unique('criteria_sets_event_id_key').on(t.eventId, t.id),
    uniqueIndex('criteria_sets_one_active_key')
      .on(t.eventId, t.kind)
      .where(sql`status = 'active'`),
    oneOf('criteria_sets_kind_check', t.kind, CRITERIA_KINDS),
    oneOf('criteria_sets_status_check', t.status, CRITERIA_SET_STATUSES),
  ],
);

export const criteria = pgTable(
  'criteria',
  {
    id: pk(),
    eventId: uuid().notNull(),
    setId: uuid().notNull(),
    name: text().notNull(),
    description: text().notNull().default(''),
    minScore: smallint().notNull().default(0),
    maxScore: smallint().notNull().default(10),
    /** Yüzde ağırlık. Kümedeki toplamın 100 olması etkinleştirme sırasında serviste kontrol edilir. */
    weight: smallint().notNull(),
    position: integer().notNull().default(0),
  },
  (t) => [
    sameEvent('criteria_set_fk', t, t.setId, criteriaSets),
    unique('criteria_event_id_key').on(t.eventId, t.id),
    unique('criteria_set_name_key').on(t.setId, t.name),
    check('criteria_weight_check', sql`${t.weight} between 1 and 100`),
    check('criteria_range_check', sql`${t.minScore} >= 0 and ${t.minScore} < ${t.maxScore}`),
  ],
);

export const evaluatorAssignments = pgTable(
  'evaluator_assignments',
  {
    id: pk(),
    eventId: uuid().notNull(),
    applicationId: uuid().notNull(),
    evaluatorId: uuid()
      .notNull()
      .references(() => users.id),
    criteriaSetId: uuid().notNull(),
    status: text({ enum: ASSIGNMENT_STATUSES }).notNull().default('pending'),
    /** Yalnızca organizatörler görür; başvuru sahibine hiçbir uçtan dönmez. */
    privateNote: text().notNull().default(''),
    recusedReason: text(),
    submittedAt: ts(),
    createdAt: createdAt(),
  },
  (t) => [
    sameEvent('evaluator_assignments_application_fk', t, t.applicationId, applications),
    sameEvent('evaluator_assignments_set_fk', t, t.criteriaSetId, criteriaSets),
    unique('evaluator_assignments_unique_key').on(t.applicationId, t.evaluatorId, t.criteriaSetId),
    unique('evaluator_assignments_event_id_key').on(t.eventId, t.id),
    index('evaluator_assignments_evaluator_idx').on(t.evaluatorId, t.status),
    oneOf('evaluator_assignments_status_check', t.status, ASSIGNMENT_STATUSES),
  ],
);

export const evaluationScores = pgTable(
  'evaluation_scores',
  {
    eventId: uuid().notNull(),
    assignmentId: uuid().notNull(),
    criterionId: uuid().notNull(),
    score: smallint().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.assignmentId, t.criterionId] }),
    sameEvent('evaluation_scores_assignment_fk', t, t.assignmentId, evaluatorAssignments),
    sameEvent('evaluation_scores_criterion_fk', t, t.criterionId, criteria),
  ],
);

/** Asil/yedek listesi. Kesinleşince dondurulur; hata çıkarsa yeni sürüm açılır, eskisi saklanır. */
export const selectionLists = pgTable(
  'selection_lists',
  {
    id: pk(),
    eventId: uuid().notNull(),
    version: integer().notNull(),
    status: text({ enum: SELECTION_LIST_STATUSES }).notNull().default('draft'),
    criteriaSetId: uuid().notNull(),
    reason: text(),
    createdBy: uuid()
      .notNull()
      .references(() => users.id),
    finalizedBy: uuid().references(() => users.id),
    finalizedAt: ts(),
    /** Sonuçların adaylara açıklandığı an. Açıklanmadan hiçbir aday yüzeyinde seçim sonucu görünmez. */
    publishedAt: ts(),
    createdAt: createdAt(),
  },
  (t) => [
    sameEvent('selection_lists_set_fk', t, t.criteriaSetId, criteriaSets),
    unique('selection_lists_event_version_key').on(t.eventId, t.version),
    unique('selection_lists_event_id_key').on(t.eventId, t.id),
    uniqueIndex('selection_lists_one_final_key')
      .on(t.eventId)
      .where(sql`status = 'final'`),
    oneOf('selection_lists_status_check', t.status, SELECTION_LIST_STATUSES),
  ],
);

export const selectionEntries = pgTable(
  'selection_entries',
  {
    id: pk(),
    eventId: uuid().notNull(),
    listId: uuid().notNull(),
    applicationId: uuid().notNull(),
    category: text({ enum: CATEGORIES }).notNull(),
    outcome: text({ enum: SELECTION_OUTCOMES }).notNull(),
    rank: integer().notNull(),
    score: numeric({ precision: 6, scale: 2, mode: 'number' }).notNull(),
    /** Puanın dökümü (ölçüt ortalamaları, öncelik puanları); ekranda gerekçe olarak gösterilir. */
    breakdown: jsonb().$type<Record<string, number>>().notNull(),
    isManual: boolean().notNull().default(false),
    manualReason: text(),
  },
  (t) => [
    sameEvent('selection_entries_list_fk', t, t.listId, selectionLists),
    sameEvent('selection_entries_application_fk', t, t.applicationId, applications),
    unique('selection_entries_list_application_key').on(t.listId, t.applicationId),
    unique('selection_entries_list_rank_key').on(t.listId, t.category, t.rank),
    oneOf('selection_entries_category_check', t.category, CATEGORIES),
    oneOf('selection_entries_outcome_check', t.outcome, SELECTION_OUTCOMES),
    check('selection_entries_manual_check', sql`not ${t.isManual} or ${t.manualReason} is not null`),
  ],
);

/** Değerlendiriciye bilgi olarak gösterilen GitHub özeti. Otomatik puana dönüşmez. */
export interface GithubSummary {
  publicRepos: number;
  followers: number;
  /** Depo sayısına göre en çok kullanılan diller. */
  languages: Record<string, number>;
  /** En son güncellenen deponun zamanı (ISO). */
  lastPushAt: string | null;
  createdAt: string;
}

/**
 * GitHub API'den alınan son özet. GitHub yanıt vermezse (kesinti, kota) bu kayıt gösterilir:
 * değerlendirme durmaz, eksik veri sıfır puana çevrilmez (kabul testi 21).
 */
export const githubProfiles = pgTable('github_profiles', {
  /** Küçük harfe çevrilmiş kullanıcı adı. */
  username: text().primaryKey(),
  summary: jsonb().$type<GithubSummary>(),
  /** Son başarılı sorgu. Boşsa hiç alınamadı. */
  fetchedAt: ts(),
  lastAttemptAt: ts().notNull(),
  /** 'not_found' | 'unavailable' | 'rate_limited' */
  lastError: text(),
});
