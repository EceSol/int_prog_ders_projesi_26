import {
  AWARD_KINDS,
  CATEGORIES,
  CREATIVE_INPUT_KINDS,
  GAME_STATUSES,
  GAME_VERSION_STATUSES,
  JURY_EVALUATION_STATUSES,
  TASK_STATUSES,
  TEAM_GENERATION_STATUSES,
  TICKET_STATUSES,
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
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { participants } from './applications.js';
import { criteria, criteriaSets } from './evaluation.js';
import { events, files } from './events.js';
import { createdAt, oneOf, pk, sameEvent, ts, updatedAt } from './helpers.js';
import { users } from './identity.js';

export const creativeInputTypes = pgTable(
  'creative_input_types',
  {
    id: pk(),
    eventId: uuid()
      .notNull()
      .references(() => events.id),
    kind: text({ enum: CREATIVE_INPUT_KINDS }).notNull(),
    label: text().notNull(),
    /** Kişi başına kaç tane istendiği (örn. iki kavram, iki renk, bir cümle). */
    count: smallint().notNull().default(1),
    maxLength: smallint().notNull().default(40),
    position: integer().notNull().default(0),
  },
  (t) => [
    unique('creative_input_types_event_id_key').on(t.eventId, t.id),
    oneOf('creative_input_types_kind_check', t.kind, CREATIVE_INPUT_KINDS),
    check('creative_input_types_count_check', sql`${t.count} between 1 and 10`),
  ],
);

export const creativeInputs = pgTable(
  'creative_inputs',
  {
    id: pk(),
    eventId: uuid().notNull(),
    participantId: uuid().notNull(),
    typeId: uuid().notNull(),
    slot: smallint().notNull(),
    value: text().notNull(),
    updatedAt: updatedAt(),
  },
  (t) => [
    sameEvent('creative_inputs_participant_fk', t, t.participantId, participants),
    sameEvent('creative_inputs_type_fk', t, t.typeId, creativeInputTypes),
    unique('creative_inputs_slot_key').on(t.participantId, t.typeId, t.slot),
    check('creative_inputs_slot_check', sql`${t.slot} >= 1`),
  ],
);

export interface TeamRules {
  teamCount: number;
  programmersPerTeam: number;
  designersPerTeam: number;
}

/** Takım dağıtımı denemesi. Önizleme burada durur; takımlar ancak onaylanınca oluşur. */
export const teamGenerations = pgTable(
  'team_generations',
  {
    id: pk(),
    eventId: uuid()
      .notNull()
      .references(() => events.id),
    version: integer().notNull(),
    status: text({ enum: TEAM_GENERATION_STATUSES }).notNull().default('preview'),
    /** Aynı tohum ve kadro her zaman aynı dağılımı verir: sonuç yeniden üretilebilir. */
    seed: text().notNull(),
    rules: jsonb().$type<TeamRules>().notNull(),
    /** Önizleme sırasındaki kadronun özeti; onayda kadro değişmişse önizleme geçersizdir. */
    rosterHash: text().notNull(),
    preview: jsonb().$type<{ number: number; participantIds: string[] }[]>().notNull(),
    createdBy: uuid()
      .notNull()
      .references(() => users.id),
    createdAt: createdAt(),
    approvedBy: uuid().references(() => users.id),
    approvedAt: ts(),
  },
  (t) => [
    unique('team_generations_event_version_key').on(t.eventId, t.version),
    unique('team_generations_event_id_key').on(t.eventId, t.id),
    uniqueIndex('team_generations_one_approved_key')
      .on(t.eventId)
      .where(sql`status = 'approved'`),
    oneOf('team_generations_status_check', t.status, TEAM_GENERATION_STATUSES),
  ],
);

export const teams = pgTable(
  'teams',
  {
    id: pk(),
    eventId: uuid().notNull(),
    generationId: uuid().notNull(),
    number: smallint().notNull(),
    name: text().notNull(),
    bio: text().notNull().default(''),
    logoFileId: uuid(),
    repositoryUrl: text(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    sameEvent('teams_generation_fk', t, t.generationId, teamGenerations),
    sameEvent('teams_logo_fk', t, t.logoFileId, files),
    unique('teams_event_id_key').on(t.eventId, t.id),
    unique('teams_event_number_key').on(t.eventId, t.number),
    unique('teams_event_name_key').on(t.eventId, t.name),
  ],
);

export const teamMembers = pgTable(
  'team_members',
  {
    id: pk(),
    eventId: uuid().notNull(),
    teamId: uuid().notNull(),
    participantId: uuid().notNull(),
    category: text({ enum: CATEGORIES }).notNull(),
    duty: text().notNull().default(''),
    joinedAt: createdAt(),
    leftAt: ts(),
  },
  (t) => [
    sameEvent('team_members_team_fk', t, t.teamId, teams),
    sameEvent('team_members_participant_fk', t, t.participantId, participants),
    unique('team_members_event_id_key').on(t.eventId, t.id),
    // Bir katılımcı aynı anda tek takımda olabilir; eski üyelikler geçmiş olarak kalır.
    uniqueIndex('team_members_one_active_key')
      .on(t.participantId)
      .where(sql`left_at is null`),
    index('team_members_team_idx').on(t.teamId),
    oneOf('team_members_category_check', t.category, CATEGORIES),
  ],
);

export const teamChanges = pgTable(
  'team_changes',
  {
    id: pk(),
    eventId: uuid().notNull(),
    participantId: uuid().notNull(),
    fromTeamId: uuid(),
    toTeamId: uuid(),
    reason: text().notNull(),
    changedBy: uuid()
      .notNull()
      .references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    sameEvent('team_changes_participant_fk', t, t.participantId, participants),
    sameEvent('team_changes_from_fk', t, t.fromTeamId, teams),
    sameEvent('team_changes_to_fk', t, t.toTeamId, teams),
    index('team_changes_event_idx').on(t.eventId, t.createdAt),
  ],
);

/**
 * Yarışma. Tema "saati gelince bayrağı çevir" işiyle açılmaz: her okumada
 * reveal_at <= veritabanı saati kontrol edilir, bu yüzden erken sızamaz.
 */
export const jams = pgTable(
  'jams',
  {
    eventId: uuid()
      .primaryKey()
      .references(() => events.id),
    themeTitle: text().notNull().default(''),
    themeDescription: text().notNull().default(''),
    revealAt: ts().notNull(),
    startsAt: ts().notNull(),
    submissionDeadline: ts().notNull(),
    rules: text().notNull().default(''),
    updatedAt: updatedAt(),
  },
  (t) => [
    check(
      'jams_range_check',
      sql`${t.startsAt} < ${t.submissionDeadline} and ${t.revealAt} < ${t.submissionDeadline}`,
    ),
  ],
);

/** Süre uzatma: team_id boşsa herkese, doluysa yalnızca o takıma. */
export const deadlineExtensions = pgTable(
  'deadline_extensions',
  {
    id: pk(),
    eventId: uuid()
      .notNull()
      .references(() => events.id),
    teamId: uuid(),
    newDeadline: ts().notNull(),
    reason: text().notNull(),
    createdBy: uuid()
      .notNull()
      .references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    sameEvent('deadline_extensions_team_fk', t, t.teamId, teams),
    index('deadline_extensions_event_idx').on(t.eventId, t.teamId),
  ],
);

export const teamTasks = pgTable(
  'team_tasks',
  {
    id: pk(),
    eventId: uuid().notNull(),
    teamId: uuid().notNull(),
    title: text().notNull(),
    description: text().notNull().default(''),
    assigneeId: uuid(),
    status: text({ enum: TASK_STATUSES }).notNull().default('todo'),
    position: integer().notNull().default(0),
    createdBy: uuid()
      .notNull()
      .references(() => users.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    sameEvent('team_tasks_team_fk', t, t.teamId, teams),
    sameEvent('team_tasks_assignee_fk', t, t.assigneeId, teamMembers),
    index('team_tasks_team_idx').on(t.teamId, t.status),
    oneOf('team_tasks_status_check', t.status, TASK_STATUSES),
  ],
);

export const devlogs = pgTable(
  'devlogs',
  {
    id: pk(),
    eventId: uuid().notNull(),
    teamId: uuid().notNull(),
    authorId: uuid()
      .notNull()
      .references(() => users.id),
    title: text().notNull(),
    body: text().notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    sameEvent('devlogs_team_fk', t, t.teamId, teams),
    index('devlogs_team_idx').on(t.teamId, t.createdAt),
  ],
);

export const supportTickets = pgTable(
  'support_tickets',
  {
    id: pk(),
    eventId: uuid().notNull(),
    teamId: uuid().notNull(),
    createdBy: uuid()
      .notNull()
      .references(() => users.id),
    subject: text().notNull(),
    body: text().notNull(),
    status: text({ enum: TICKET_STATUSES }).notNull().default('open'),
    assigneeId: uuid().references(() => users.id),
    resolution: text(),
    resolvedAt: ts(),
    createdAt: createdAt(),
  },
  (t) => [
    sameEvent('support_tickets_team_fk', t, t.teamId, teams),
    index('support_tickets_event_status_idx').on(t.eventId, t.status),
    oneOf('support_tickets_status_check', t.status, TICKET_STATUSES),
  ],
);

export const games = pgTable(
  'games',
  {
    id: pk(),
    eventId: uuid().notNull(),
    teamId: uuid().notNull().unique(),
    slug: text().notNull().unique(),
    title: text().notNull(),
    description: text().notNull().default(''),
    genre: text().notNull().default(''),
    engine: text().notNull().default(''),
    technologies: text()
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    coverFileId: uuid(),
    videoUrl: text(),
    sourceUrl: text(),
    instructions: text().notNull().default(''),
    status: text({ enum: GAME_STATUSES }).notNull().default('draft'),
    publishedBy: uuid().references(() => users.id),
    publishedAt: ts(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    sameEvent('games_team_fk', t, t.teamId, teams),
    sameEvent('games_cover_fk', t, t.coverFileId, files),
    unique('games_event_id_key').on(t.eventId, t.id),
    index('games_event_status_idx').on(t.eventId, t.status),
    oneOf('games_status_check', t.status, GAME_STATUSES),
  ],
);

export const gameScreenshots = pgTable(
  'game_screenshots',
  {
    eventId: uuid().notNull(),
    gameId: uuid().notNull(),
    fileId: uuid().notNull(),
    position: smallint().notNull().default(0),
  },
  (t) => [
    primaryKey({ columns: [t.gameId, t.fileId] }),
    sameEvent('game_screenshots_game_fk', t, t.gameId, games),
    sameEvent('game_screenshots_file_fk', t, t.fileId, files),
  ],
);

/** Her teslim yeni bir sürümdür. Jüriye giden ve yayımlanan sürüm açıkça işaretlenir. */
export const gameVersions = pgTable(
  'game_versions',
  {
    id: pk(),
    eventId: uuid().notNull(),
    gameId: uuid().notNull(),
    version: integer().notNull(),
    status: text({ enum: GAME_VERSION_STATUSES }).notNull().default('processing'),
    /** Sürümün neden geçersiz olduğu (zip reddedildi, tarama zararlı buldu). Kullanıcıya gösterilir. */
    statusDetail: text(),
    buildFileId: uuid(),
    downloadUrl: text(),
    isPlayableInBrowser: boolean().notNull().default(false),
    notes: text().notNull().default(''),
    isFinal: boolean().notNull().default(false),
    isPublished: boolean().notNull().default(false),
    submittedBy: uuid()
      .notNull()
      .references(() => users.id),
    submittedAt: ts().notNull(),
  },
  (t) => [
    sameEvent('game_versions_game_fk', t, t.gameId, games),
    sameEvent('game_versions_build_fk', t, t.buildFileId, files),
    unique('game_versions_game_version_key').on(t.gameId, t.version),
    unique('game_versions_event_id_key').on(t.eventId, t.id),
    uniqueIndex('game_versions_one_final_key')
      .on(t.gameId)
      .where(sql`is_final`),
    uniqueIndex('game_versions_one_published_key')
      .on(t.gameId)
      .where(sql`is_published`),
    oneOf('game_versions_status_check', t.status, GAME_VERSION_STATUSES),
    check('game_versions_source_check', sql`num_nonnulls(${t.buildFileId}, ${t.downloadUrl}) >= 1`),
  ],
);

/**
 * Tarayıcıda oynanan sürümün açılmış dosyaları. Her dosya depoda rastgele bir anahtarla durur; oyun adresindeki
 * yol bu tabloda (sürüm + yol) aranır, diskte bir yola çevrilmez: yol kaçışı bu yüzden mümkün değildir.
 */
export const gameVersionFiles = pgTable(
  'game_version_files',
  {
    eventId: uuid().notNull(),
    versionId: uuid().notNull(),
    /** Zip içindeki yol, kök klasörü atılmış, "/" ayraçlı ("js/oyun.js"). */
    path: text().notNull(),
    storageKey: text().notNull().unique(),
    sizeBytes: bigint({ mode: 'number' }).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.versionId, t.path] }),
    sameEvent('game_version_files_version_fk', t, t.versionId, gameVersions),
    check('game_version_files_size_check', sql`${t.sizeBytes} >= 0`),
  ],
);

/** Jüri değerlendirmesi: jüri üyesi + oyunun kesin sürümü + ölçüt sürümü. */
export const juryEvaluations = pgTable(
  'jury_evaluations',
  {
    id: pk(),
    eventId: uuid().notNull(),
    gameVersionId: uuid().notNull(),
    jurorId: uuid()
      .notNull()
      .references(() => users.id),
    criteriaSetId: uuid().notNull(),
    status: text({ enum: JURY_EVALUATION_STATUSES }).notNull().default('draft'),
    feedback: text().notNull().default(''),
    submittedAt: ts(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    sameEvent('jury_evaluations_version_fk', t, t.gameVersionId, gameVersions),
    sameEvent('jury_evaluations_set_fk', t, t.criteriaSetId, criteriaSets),
    unique('jury_evaluations_unique_key').on(t.gameVersionId, t.jurorId, t.criteriaSetId),
    unique('jury_evaluations_event_id_key').on(t.eventId, t.id),
    index('jury_evaluations_juror_idx').on(t.jurorId, t.status),
    oneOf('jury_evaluations_status_check', t.status, JURY_EVALUATION_STATUSES),
  ],
);

export const juryScores = pgTable(
  'jury_scores',
  {
    eventId: uuid().notNull(),
    evaluationId: uuid().notNull(),
    criterionId: uuid().notNull(),
    score: smallint().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.evaluationId, t.criterionId] }),
    sameEvent('jury_scores_evaluation_fk', t, t.evaluationId, juryEvaluations),
    sameEvent('jury_scores_criterion_fk', t, t.criterionId, criteria),
  ],
);

export const awardCategories = pgTable(
  'award_categories',
  {
    id: pk(),
    eventId: uuid()
      .notNull()
      .references(() => events.id),
    name: text().notNull(),
    description: text().notNull().default(''),
    kind: text({ enum: AWARD_KINDS }).notNull().default('jury'),
    position: integer().notNull().default(0),
  },
  (t) => [
    unique('award_categories_event_id_key').on(t.eventId, t.id),
    unique('award_categories_event_name_key').on(t.eventId, t.name),
    oneOf('award_categories_kind_check', t.kind, AWARD_KINDS),
  ],
);

export const awards = pgTable(
  'awards',
  {
    id: pk(),
    eventId: uuid().notNull(),
    categoryId: uuid().notNull(),
    gameId: uuid().notNull(),
    rank: smallint().notNull().default(1),
    note: text().notNull().default(''),
    createdBy: uuid()
      .notNull()
      .references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    sameEvent('awards_category_fk', t, t.categoryId, awardCategories),
    sameEvent('awards_game_fk', t, t.gameId, games),
    unique('awards_event_id_key').on(t.eventId, t.id),
    unique('awards_category_rank_key').on(t.categoryId, t.rank),
    unique('awards_category_game_key').on(t.categoryId, t.gameId),
  ],
);

/** Halk oyu. Sonuç ayrı bir sayaçtan değil bu satırların sayısından hesaplanır. */
export const publicVotes = pgTable(
  'public_votes',
  {
    id: pk(),
    eventId: uuid().notNull(),
    categoryId: uuid().notNull(),
    gameId: uuid().notNull(),
    voterId: uuid()
      .notNull()
      .references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    sameEvent('public_votes_category_fk', t, t.categoryId, awardCategories),
    sameEvent('public_votes_game_fk', t, t.gameId, games),
    unique('public_votes_category_voter_key').on(t.categoryId, t.voterId),
    index('public_votes_count_idx').on(t.categoryId, t.gameId),
  ],
);
