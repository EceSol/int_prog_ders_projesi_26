import { MEDIA_PHOTO_LIMIT, MEDIA_VISIBILITIES } from '@gamejam/shared';
import { sql } from 'drizzle-orm';
import { check, index, integer, pgTable, primaryKey, text, unique, uuid } from 'drizzle-orm/pg-core';
import { eventRoles, events, files } from './events.js';
import { createdAt, oneOf, pk, sameEvent, ts } from './helpers.js';
import { users } from './identity.js';
import { teams } from './jam.js';

const eventId = () =>
  uuid()
    .notNull()
    .references(() => events.id);
const userId = () =>
  uuid()
    .notNull()
    .references(() => users.id);

export const mediaPosts = pgTable(
  'media_posts',
  {
    id: pk(),
    eventId: eventId(),
    authorId: userId(),
    description: text().notNull(),
    album: text(),
    teamId: uuid(),
    visibility: text({ enum: MEDIA_VISIBILITIES }).notNull(),
    videoUrl: text(),
    approvedAt: ts(),
    hiddenAt: ts(),
    deletedAt: ts(),
    createdAt: createdAt(),
  },
  (t) => [
    unique('media_posts_event_id_key').on(t.eventId, t.id),
    sameEvent('media_posts_team_fk', t, t.teamId, teams),
    oneOf('media_posts_visibility_check', t.visibility, MEDIA_VISIBILITIES),
    check('media_posts_description_check', sql`char_length(${t.description}) between 1 and 3000`),
    check('media_posts_album_check', sql`char_length(${t.album}) between 1 and 80`),
    check('media_posts_video_check', sql`char_length(${t.videoUrl}) between 1 and 500`),
    index('media_posts_feed_idx')
      .on(t.eventId, t.createdAt, t.id)
      .where(sql`deleted_at is null`),
    index('media_posts_public_idx')
      .on(t.createdAt, t.id)
      .where(
        sql`visibility = 'public' and approved_at is not null and hidden_at is null and deleted_at is null`,
      ),
  ],
);

export const mediaPhotos = pgTable(
  'media_photos',
  {
    eventId: eventId(),
    postId: uuid().notNull(),
    fileId: uuid().notNull().unique(),
    position: integer().notNull(),
    smallKey: uuid().notNull().defaultRandom().unique(),
    mediumKey: uuid().notNull().defaultRandom().unique(),
    smallWidth: integer(),
    smallHeight: integer(),
    width: integer(),
    height: integer(),
  },
  (t) => [
    primaryKey({ columns: [t.postId, t.position] }),
    sameEvent('media_photos_post_fk', t, t.postId, mediaPosts),
    sameEvent('media_photos_file_fk', t, t.fileId, files),
    check(
      'media_photos_position_check',
      sql`${t.position} >= 0 and ${t.position} < ${sql.raw(String(MEDIA_PHOTO_LIMIT))}`,
    ),
    check(
      'media_photos_dimensions_check',
      sql`num_nonnulls(${t.smallWidth}, ${t.smallHeight}, ${t.width}, ${t.height}) = 0 or (
        num_nonnulls(${t.smallWidth}, ${t.smallHeight}, ${t.width}, ${t.height}) = 4 and
        ${t.smallWidth} between 1 and 480 and ${t.smallHeight} between 1 and 480 and
        ${t.width} between ${t.smallWidth} and 1200 and ${t.height} between ${t.smallHeight} and 1200)`,
    ),
  ],
);

export const mediaTags = pgTable(
  'media_tags',
  {
    eventId: eventId(),
    postId: uuid().notNull(),
    eventRoleId: uuid().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.postId, t.eventRoleId] }),
    sameEvent('media_tags_post_fk', t, t.postId, mediaPosts),
    sameEvent('media_tags_role_fk', t, t.eventRoleId, eventRoles).onDelete('cascade'),
  ],
);

export const mediaLikes = pgTable(
  'media_likes',
  {
    eventId: eventId(),
    postId: uuid().notNull(),
    userId: userId(),
  },
  (t) => [
    primaryKey({ columns: [t.postId, t.userId] }),
    sameEvent('media_likes_post_fk', t, t.postId, mediaPosts),
  ],
);

export const mediaComments = pgTable(
  'media_comments',
  {
    id: pk(),
    eventId: eventId(),
    postId: uuid().notNull(),
    authorId: userId(),
    body: text().notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    sameEvent('media_comments_post_fk', t, t.postId, mediaPosts),
    check('media_comments_body_check', sql`char_length(${t.body}) between 1 and 1000`),
    index('media_comments_post_idx').on(t.postId, t.createdAt, t.id),
  ],
);

export const mediaReports = pgTable(
  'media_reports',
  {
    id: pk(),
    eventId: eventId(),
    postId: uuid().notNull(),
    reporterId: userId(),
    reason: text().notNull(),
    closedAt: ts(),
    createdAt: createdAt(),
  },
  (t) => [
    sameEvent('media_reports_post_fk', t, t.postId, mediaPosts),
    unique('media_reports_once_key').on(t.postId, t.reporterId),
    check('media_reports_reason_check', sql`char_length(${t.reason}) between 5 and 500`),
    index('media_reports_event_idx').on(t.eventId, t.createdAt, t.id),
  ],
);
