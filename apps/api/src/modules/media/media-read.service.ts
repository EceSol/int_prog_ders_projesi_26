import type { MediaFeedQuery, MediaPost, PublicMediaPost, PublicMediaQuery } from '@gamejam/shared';
import { Inject, Injectable } from '@nestjs/common';
import {
  and,
  asc,
  count,
  desc,
  eq,
  exists,
  inArray,
  isNotNull,
  isNull,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import type { Actor, EventContext } from '../../common/access/access.js';
import { notFound } from '../../common/errors/app-error.js';
import { DB, type Db, type DbOrTx } from '../../db/client.js';
import {
  eventRoles,
  events,
  files,
  mediaComments,
  mediaLikes,
  mediaPhotos,
  mediaPosts,
  mediaReports,
  mediaTags,
  teams,
  users,
} from '../../db/schema/index.js';
import { FileStorage } from '../files/file-storage.js';
import { canModerateMedia, publicMedia, visibleToMembers } from './media-access.js';

const publicEvents = () => inArray(events.status, ['published', 'archived']);
const cleanPhoto = () =>
  and(eq(files.status, 'clean'), isNull(files.deletedAt), isNotNull(mediaPhotos.width));

@Injectable()
export class MediaReadService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly storage: FileStorage,
  ) {}

  async options(eventId: string) {
    const eventTeams = await this.db
      .select({ id: teams.id, name: teams.name })
      .from(teams)
      .where(eq(teams.eventId, eventId))
      .orderBy(asc(teams.name));
    const people = await this.db
      .selectDistinct({ id: users.id, name: users.name })
      .from(eventRoles)
      .innerJoin(users, eq(users.id, eventRoles.userId))
      .where(and(eq(eventRoles.eventId, eventId), eq(users.status, 'active')))
      .orderBy(asc(users.name), asc(users.id));
    return { teams: eventTeams, people };
  }

  async feed(actor: Actor, event: EventContext, query: MediaFeedQuery, moderation = false) {
    return this.db.transaction(
      async (tx) => {
        const manage = canModerateMedia(actor, event);
        const where = and(
          eq(mediaPosts.eventId, event.id),
          isNull(mediaPosts.deletedAt),
          moderation
            ? or(
                isNotNull(mediaPosts.hiddenAt),
                and(eq(mediaPosts.visibility, 'public'), isNull(mediaPosts.approvedAt)),
                exists(
                  tx
                    .select({ id: mediaReports.id })
                    .from(mediaReports)
                    .where(and(eq(mediaReports.postId, mediaPosts.id), isNull(mediaReports.closedAt))),
                ),
              )
            : or(visibleToMembers(), eq(mediaPosts.authorId, actor.userId)),
          query.postId ? eq(mediaPosts.id, query.postId) : undefined,
          query.album ? eq(mediaPosts.album, query.album) : undefined,
          query.teamId ? eq(mediaPosts.teamId, query.teamId) : undefined,
          query.date
            ? sql`(${mediaPosts.createdAt} at time zone 'Europe/Istanbul')::date = ${query.date}::date`
            : undefined,
        );
        if (query.teamId) {
          const [team] = await tx
            .select({ id: teams.id })
            .from(teams)
            .where(and(eq(teams.id, query.teamId), eq(teams.eventId, event.id)));
          if (!team) throw notFound('Takım');
        }
        const { rows, total } = await this.posts(tx, where, query);
        const ids = rows.map(({ post }) => post.id);
        const related = await this.related(tx, ids);
        const likes = ids.length
          ? await tx
              .select({
                postId: mediaLikes.postId,
                total: count(),
                mine: sql<boolean>`bool_or(${mediaLikes.userId} = ${actor.userId})`,
              })
              .from(mediaLikes)
              .where(inArray(mediaLikes.postId, ids))
              .groupBy(mediaLikes.postId)
          : [];
        const comments = ids.length
          ? await tx
              .select({
                postId: mediaComments.postId,
                id: mediaComments.id,
                body: mediaComments.body,
                name: users.name,
                authorId: mediaComments.authorId,
              })
              .from(mediaComments)
              .innerJoin(users, eq(users.id, mediaComments.authorId))
              .where(inArray(mediaComments.postId, ids))
              .orderBy(asc(mediaComments.createdAt), asc(mediaComments.id))
          : [];
        const reported = ids.length
          ? await tx
              .select({ postId: mediaReports.postId })
              .from(mediaReports)
              .where(and(inArray(mediaReports.postId, ids), eq(mediaReports.reporterId, actor.userId)))
          : [];

        const items: MediaPost[] = rows.map((row) => {
          const { post } = row;
          const mine = post.authorId === actor.userId;
          const canSeePhoto = !post.hiddenAt || manage;
          const ownPhotos = related.photos.filter((photo) => photo.postId === post.id);
          const like = likes.find(({ postId }) => post.id === postId);
          return {
            ...this.publicPost(row, related, canSeePhoto),
            visibility: post.visibility,
            approved: Boolean(post.approvedAt),
            hidden: Boolean(post.hiddenAt),
            teamId: post.teamId,
            mine,
            photoCount: ownPhotos.length,
            photoStatuses:
              mine || moderation
                ? ownPhotos.map(({ fileId, status, deletedAt }) => ({
                    id: fileId,
                    status: deletedAt && status !== 'rejected' ? 'removed' : status,
                  }))
                : [],
            tags: related.tags
              .filter(({ postId }) => postId === post.id)
              .map(({ name, userId }) => ({
                name,
                mine: userId === actor.userId,
              })),
            likes: like?.total ?? 0,
            liked: like?.mine ?? false,
            reported: reported.some(({ postId }) => postId === post.id),
            comments: comments
              .filter(({ postId }) => postId === post.id)
              .map(({ id, body, name, authorId }) => ({
                id,
                body,
                name,
                mine: authorId === actor.userId,
              })),
          };
        });
        return {
          items,
          page: query.page,
          pageSize: query.pageSize,
          total,
          manage,
          readOnly: event.status === 'archived',
        };
      },
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    );
  }

  async reports(eventId: string, page: number, pageSize: number) {
    const where = and(eq(mediaReports.eventId, eventId), isNull(mediaReports.closedAt));
    const [total] = await this.db.select({ total: count() }).from(mediaReports).where(where);
    const items = await this.db
      .select({
        id: mediaReports.id,
        postId: mediaReports.postId,
        deleted: isNotNull(mediaPosts.deletedAt).mapWith(Boolean),
        name: users.name,
        reason: mediaReports.reason,
        createdAt: mediaReports.createdAt,
      })
      .from(mediaReports)
      .innerJoin(mediaPosts, eq(mediaPosts.id, mediaReports.postId))
      .innerJoin(users, eq(users.id, mediaReports.reporterId))
      .where(where)
      .orderBy(desc(mediaReports.createdAt), desc(mediaReports.id))
      .limit(pageSize)
      .offset((page - 1) * pageSize);
    return { items, page, pageSize, total: total?.total ?? 0 };
  }

  async publicFeed(query: PublicMediaQuery, archived: boolean) {
    return this.db.transaction(
      async (tx) => {
        if (query.event) {
          const [event] = await tx
            .select({ id: events.id })
            .from(events)
            .where(
              and(eq(events.slug, query.event), archived ? eq(events.status, 'archived') : publicEvents()),
            );
          if (!event) throw notFound('Etkinlik');
        }
        const where = and(
          publicMedia(),
          archived ? eq(events.status, 'archived') : publicEvents(),
          query.event ? eq(events.slug, query.event) : undefined,
          query.year ? eq(events.year, query.year) : undefined,
        );
        const { rows, total } = await this.posts(tx, where, query);
        const related = await this.related(
          tx,
          rows.map(({ post }) => post.id),
        );
        const archiveEvents = archived
          ? await tx
              .select({ slug: events.slug, name: events.name, year: events.year })
              .from(events)
              .where(eq(events.status, 'archived'))
              .orderBy(desc(events.year), asc(events.name))
          : [];
        return {
          items: rows.map((row) => this.publicPost(row, related)),
          page: query.page,
          pageSize: query.pageSize,
          total,
          events: archiveEvents,
        };
      },
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    );
  }

  async wall(eventId: string) {
    return this.db.transaction(
      async (tx) => {
        const rows = await this.postRows(
          tx,
          and(eq(events.id, eventId), publicEvents(), publicMedia()),
        ).orderBy(asc(mediaPosts.createdAt), asc(mediaPosts.id));
        const related = await this.related(
          tx,
          rows.map(({ post }) => post.id),
        );
        return rows.map((row) => this.publicPost(row, related));
      },
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    );
  }

  async openPhoto(fileId: string, size: 'small' | 'medium', member?: { actor: Actor; event: EventContext }) {
    const access = member
      ? and(
          eq(mediaPosts.eventId, member.event.id),
          isNull(mediaPosts.deletedAt),
          canModerateMedia(member.actor, member.event)
            ? undefined
            : and(
                isNull(mediaPosts.hiddenAt),
                or(visibleToMembers(), eq(mediaPosts.authorId, member.actor.userId)),
              ),
        )
      : and(publicEvents(), publicMedia());
    const [photo] = await this.db
      .select({ key: size === 'small' ? mediaPhotos.smallKey : mediaPhotos.mediumKey })
      .from(mediaPhotos)
      .innerJoin(files, eq(mediaPhotos.fileId, files.id))
      .innerJoin(mediaPosts, eq(mediaPhotos.postId, mediaPosts.id))
      .innerJoin(events, eq(events.id, mediaPosts.eventId))
      .where(and(eq(files.id, fileId), eq(files.purpose, 'media_photo'), cleanPhoto(), access));
    if (!photo) throw notFound('Fotoğraf');
    return this.storage.read(photo.key);
  }

  private postRows(tx: DbOrTx, where: SQL | undefined) {
    return tx
      .select({
        post: mediaPosts,
        authorName: users.name,
        teamName: teams.name,
        eventSlug: events.slug,
        eventName: events.name,
        eventYear: events.year,
      })
      .from(mediaPosts)
      .innerJoin(users, eq(mediaPosts.authorId, users.id))
      .innerJoin(events, eq(events.id, mediaPosts.eventId))
      .leftJoin(teams, eq(teams.id, mediaPosts.teamId))
      .where(where);
  }

  private async posts(
    tx: DbOrTx,
    where: SQL | undefined,
    { page, pageSize }: { page: number; pageSize: number },
  ) {
    const [total] = await tx
      .select({ total: count() })
      .from(mediaPosts)
      .innerJoin(events, eq(events.id, mediaPosts.eventId))
      .where(where);
    const rows = await this.postRows(tx, where)
      .orderBy(desc(mediaPosts.createdAt), desc(mediaPosts.id))
      .limit(pageSize)
      .offset((page - 1) * pageSize);
    return { rows, total: total?.total ?? 0 };
  }

  private async related(tx: DbOrTx, ids: string[]) {
    if (!ids.length) return { photos: [], tags: [] };
    const photos = await tx
      .select({
        postId: mediaPhotos.postId,
        fileId: mediaPhotos.fileId,
        smallWidth: mediaPhotos.smallWidth,
        smallHeight: mediaPhotos.smallHeight,
        width: mediaPhotos.width,
        height: mediaPhotos.height,
        status: files.status,
        deletedAt: files.deletedAt,
      })
      .from(mediaPhotos)
      .innerJoin(files, eq(mediaPhotos.fileId, files.id))
      .where(inArray(mediaPhotos.postId, ids))
      .orderBy(asc(mediaPhotos.position));
    const tags = await tx
      .select({ postId: mediaTags.postId, name: users.name, userId: users.id })
      .from(mediaTags)
      .innerJoin(eventRoles, eq(mediaTags.eventRoleId, eventRoles.id))
      .innerJoin(users, eq(users.id, eventRoles.userId))
      .where(and(inArray(mediaTags.postId, ids), eq(users.status, 'active')))
      .orderBy(asc(users.name), asc(users.id));
    return { photos, tags };
  }

  private publicPost(
    { post, ...display }: Awaited<ReturnType<MediaReadService['posts']>>['rows'][number],
    related: Awaited<ReturnType<MediaReadService['related']>>,
    showPhotos = true,
  ): PublicMediaPost {
    const { id, description, album, videoUrl, createdAt } = post;
    const photos = showPhotos
      ? related.photos.flatMap((photo) => {
          const { fileId, status, deletedAt, width, height, smallWidth, smallHeight } = photo;
          if (
            photo.postId !== id ||
            status !== 'clean' ||
            deletedAt ||
            !width ||
            !height ||
            !smallWidth ||
            !smallHeight
          )
            return [];
          return [{ id: fileId, width, height, smallWidth, smallHeight }];
        })
      : [];
    return {
      ...display,
      id,
      description,
      album,
      videoUrl,
      createdAt: createdAt.toISOString(),
      photos,
      tags: related.tags.filter(({ postId }) => id === postId).map(({ name }) => ({ name })),
    };
  }
}
