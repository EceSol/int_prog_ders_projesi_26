import {
  MEDIA_PHOTO_LIMIT,
  MEDIA_PHOTOS_TOTAL_BYTES,
  type MediaCreateInput,
  type MediaModerationInput,
  type MediaPostInput,
} from '@gamejam/shared';
import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import type { Actor, EventContext } from '../../common/access/access.js';
import { AuditService } from '../../common/audit/audit.service.js';
import { AppError, conflict, invalidState, notFound } from '../../common/errors/app-error.js';
import { DB, type Db, type Tx } from '../../db/client.js';
import {
  eventRoles,
  files,
  mediaComments,
  mediaLikes,
  mediaPhotos,
  mediaPosts,
  mediaReports,
  mediaTags,
  notifications,
  teams,
  users,
} from '../../db/schema/index.js';
import { lockEventForWrite } from '../events/event-lock.js';
import { FileStorage } from '../files/file-storage.js';
import { FilesService, type UploadedFileData } from '../files/files.service.js';
import { canModerateMedia, visibleToMembers } from './media-access.js';
import { removeMediaPhotos } from './media-photo.js';

@Injectable()
export class MediaService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly uploads: FilesService,
    private readonly storage: FileStorage,
    private readonly audit: AuditService,
  ) {}

  async create(actor: Actor, event: EventContext, input: MediaCreateInput, photos: UploadedFileData[]) {
    if (photos.length > MEDIA_PHOTO_LIMIT || (photos.length > 0 && input.videoUrl)) {
      throw invalidState('Bir video bağlantısı veya en fazla altı fotoğraf ekle.');
    }
    if (photos.reduce((bytes, photo) => bytes + photo.size, 0) > MEDIA_PHOTOS_TOTAL_BYTES) {
      throw new AppError('PAYLOAD_TOO_LARGE', 'Fotoğrafların toplam boyutu 9 MB veya daha küçük olmalı.');
    }
    const { taggedUserIds, ...post } = input;
    const { attached } = await this.uploads.storeBatch(
      actor,
      {
        eventId: event.id,
        purpose: 'media_photo',
        uploads: photos,
        prepare: async (tx) => {
          await lockEventForWrite(tx, event.id);
        },
      },
      async (tx, stored) => {
        await this.checkTeam(tx, event.id, post.teamId);
        const roleIds = await this.tagRoles(tx, event.id, [...new Set(taggedUserIds)]);
        const [created] = await tx
          .insert(mediaPosts)
          .values({
            ...post,
            eventId: event.id,
            authorId: actor.userId,
          })
          .returning({ id: mediaPosts.id });
        const id = created!.id;
        if (stored.length) {
          await tx.insert(mediaPhotos).values(
            stored.map(({ id: fileId }, position) => ({
              eventId: event.id,
              postId: id,
              fileId,
              position,
            })),
          );
        }
        if (roleIds.length) {
          await tx.insert(mediaTags).values(
            roleIds.map((eventRoleId) => ({
              eventId: event.id,
              postId: id,
              eventRoleId,
            })),
          );
        }
        return { id };
      },
    );
    return attached!;
  }

  async edit(actor: Actor, eventId: string, id: string, input: MediaPostInput) {
    await this.db.transaction(async (tx) => {
      await lockEventForWrite(tx, eventId);
      const post = await this.find(tx, eventId, id, eq(mediaPosts.authorId, actor.userId));
      await this.checkTeam(tx, eventId, input.teamId);
      if (input.videoUrl) {
        const [photo] = await tx
          .select({ id: mediaPhotos.fileId })
          .from(mediaPhotos)
          .where(eq(mediaPhotos.postId, id))
          .limit(1);
        if (photo) throw invalidState('Fotoğraf içeren gönderiye video bağlantısı eklenemez.');
      }
      const unchanged =
        post.description === input.description &&
        post.visibility === input.visibility &&
        post.album === (input.album ?? null) &&
        post.teamId === (input.teamId ?? null) &&
        post.videoUrl === (input.videoUrl ?? null);
      if (unchanged) return;
      await tx
        .update(mediaPosts)
        .set({
          ...input,
          album: input.album ?? null,
          teamId: input.teamId ?? null,
          videoUrl: input.videoUrl ?? null,
          approvedAt: null,
        })
        .where(eq(mediaPosts.id, id));
    });
  }

  async deletePost(actor: Actor, eventId: string, id: string) {
    await this.db.transaction(async (tx) => {
      await lockEventForWrite(tx, eventId);
      await this.find(tx, eventId, id, eq(mediaPosts.authorId, actor.userId));
      await tx
        .update(mediaPosts)
        .set({ deletedAt: sql`clock_timestamp()` })
        .where(eq(mediaPosts.id, id));
      await removeMediaPhotos(tx, this.storage, eq(mediaPhotos.postId, id));
    });
  }

  async removeTag(actor: Actor, eventId: string, postId: string) {
    await this.db.transaction(async (tx) => {
      await lockEventForWrite(tx, eventId);
      const [tag] = await tx
        .delete(mediaTags)
        .where(
          and(
            eq(mediaTags.eventId, eventId),
            eq(mediaTags.postId, postId),
            inArray(
              mediaTags.eventRoleId,
              tx
                .select({ id: eventRoles.id })
                .from(eventRoles)
                .where(and(eq(eventRoles.eventId, eventId), eq(eventRoles.userId, actor.userId))),
            ),
          ),
        )
        .returning({ id: mediaTags.postId });
      if (!tag) throw notFound('Etiket');
    });
  }

  async like(actor: Actor, eventId: string, postId: string, liked: boolean) {
    await this.db.transaction(async (tx) => {
      await lockEventForWrite(tx, eventId);
      await this.find(tx, eventId, postId, visibleToMembers());
      if (liked) {
        await tx.insert(mediaLikes).values({ eventId, postId, userId: actor.userId }).onConflictDoNothing();
      } else {
        await tx
          .delete(mediaLikes)
          .where(and(eq(mediaLikes.postId, postId), eq(mediaLikes.userId, actor.userId)));
      }
    });
  }

  async comment(actor: Actor, eventId: string, postId: string, body: string) {
    return this.db.transaction(async (tx) => {
      await lockEventForWrite(tx, eventId);
      await this.find(tx, eventId, postId, visibleToMembers());
      const [comment] = await tx
        .insert(mediaComments)
        .values({
          eventId,
          postId,
          body,
          authorId: actor.userId,
        })
        .returning({ id: mediaComments.id });
      return comment;
    });
  }

  /** Kişi kendi yorumunu, organizatör uygunsuz yorumu siler; organizatörün sildiği denetim kaydına yazılır. */
  async deleteComment(actor: Actor, event: EventContext, postId: string, commentId: string) {
    const eventId = event.id;
    await this.db.transaction(async (tx) => {
      await lockEventForWrite(tx, eventId);
      const [comment] = await tx
        .delete(mediaComments)
        .where(
          and(
            eq(mediaComments.id, commentId),
            eq(mediaComments.eventId, eventId),
            eq(mediaComments.postId, postId),
            canModerateMedia(actor, event) ? undefined : eq(mediaComments.authorId, actor.userId),
          ),
        )
        .returning({ authorId: mediaComments.authorId });
      if (!comment) throw notFound('Yorum');
      if (comment.authorId !== actor.userId) {
        await this.audit.record(tx, actor, {
          action: 'media.comment_removed',
          entityType: 'media_comment',
          entityId: commentId,
          eventId,
          details: { postId, authorId: comment.authorId },
        });
      }
    });
  }

  async report(actor: Actor, eventId: string, postId: string, reason: string) {
    await this.db.transaction(async (tx) => {
      await lockEventForWrite(tx, eventId);
      await this.find(tx, eventId, postId, visibleToMembers());
      const [report] = await tx
        .insert(mediaReports)
        .values({
          eventId,
          postId,
          reason,
          reporterId: actor.userId,
        })
        .onConflictDoNothing({ target: [mediaReports.postId, mediaReports.reporterId] })
        .returning({ id: mediaReports.id });
      if (!report) throw conflict('Bu gönderiyi daha önce bildirdin.');
      const recipients = await tx
        .selectDistinct({ id: users.id })
        .from(users)
        .leftJoin(
          eventRoles,
          and(
            eq(eventRoles.userId, users.id),
            eq(eventRoles.eventId, eventId),
            eq(eventRoles.role, 'organizer'),
          ),
        )
        .where(
          and(eq(users.status, 'active'), or(eq(users.isAdmin, true), eq(eventRoles.role, 'organizer'))),
        );
      if (recipients.length) {
        await tx.insert(notifications).values(
          recipients.map(({ id }) => ({
            eventId,
            userId: id,
            dedupeKey: `media-report:${report.id}`,
            title: 'Paylaşım bildirimi',
            body: 'Bir gönderi moderasyon için bildirildi.',
            link: `/panel/${eventId}/paylasimlar?mode=moderation#moderasyon`,
          })),
        );
      }
    });
  }

  async moderate(actor: Actor, eventId: string, id: string, { action, reason }: MediaModerationInput) {
    await this.db.transaction(async (tx) => {
      await lockEventForWrite(tx, eventId);
      const post = await this.find(tx, eventId, id);
      const now = sql`clock_timestamp()`;
      if (action === 'approve') {
        if (post.visibility !== 'public' || post.approvedAt || post.hiddenAt) {
          throw invalidState('Yalnızca onay bekleyen ve gizli olmayan herkese açık gönderi onaylanabilir.');
        }
        const [pending] = await tx
          .select({ id: files.id })
          .from(mediaPhotos)
          .innerJoin(files, eq(files.id, mediaPhotos.fileId))
          .where(and(eq(mediaPhotos.postId, id), inArray(files.status, ['quarantined', 'scan_failed'])))
          .limit(1);
        if (pending) throw invalidState('Fotoğrafların güvenlik taraması sürüyor.');
        await tx.update(mediaPosts).set({ approvedAt: now }).where(eq(mediaPosts.id, id));
      } else {
        const hiding = action === 'hide';
        if (hiding === Boolean(post.hiddenAt)) throw invalidState('Gönderi zaten bu durumda.');
        await tx
          .update(mediaPosts)
          .set({ hiddenAt: hiding ? now : null })
          .where(eq(mediaPosts.id, id));
      }
      await this.audit.record(tx, actor, {
        action: `media.${action}`,
        entityType: 'media_post',
        entityId: id,
        eventId,
        reason,
      });
    });
  }

  async closeReport(actor: Actor, eventId: string, id: string, reason: string) {
    await this.db.transaction(async (tx) => {
      await lockEventForWrite(tx, eventId);
      const [report] = await tx
        .update(mediaReports)
        .set({ closedAt: sql`clock_timestamp()` })
        .where(and(eq(mediaReports.id, id), eq(mediaReports.eventId, eventId), isNull(mediaReports.closedAt)))
        .returning({ postId: mediaReports.postId });
      if (!report) throw notFound('Açık bildirim');
      await this.audit.record(tx, actor, {
        action: 'media.report_closed',
        entityType: 'media_report',
        entityId: id,
        eventId,
        reason,
        details: { postId: report.postId },
      });
    });
  }

  private async find(tx: Tx, eventId: string, id: string, condition?: ReturnType<typeof eq>) {
    const [post] = await tx
      .select()
      .from(mediaPosts)
      .where(
        and(eq(mediaPosts.id, id), eq(mediaPosts.eventId, eventId), isNull(mediaPosts.deletedAt), condition),
      );
    if (!post) throw notFound('Gönderi');
    return post;
  }

  private async checkTeam(tx: Tx, eventId: string, id: string | null | undefined) {
    if (!id) return;
    const [team] = await tx
      .select({ id: teams.id })
      .from(teams)
      .where(and(eq(teams.id, id), eq(teams.eventId, eventId)));
    if (!team) throw notFound('Takım');
  }

  private async tagRoles(tx: Tx, eventId: string, ids: string[]) {
    if (!ids.length) return [];
    const rows = await tx
      .selectDistinctOn([eventRoles.userId], { id: eventRoles.id })
      .from(eventRoles)
      .innerJoin(users, eq(users.id, eventRoles.userId))
      .where(
        and(eq(eventRoles.eventId, eventId), inArray(eventRoles.userId, ids), eq(users.status, 'active')),
      )
      .orderBy(asc(eventRoles.userId), asc(eventRoles.id));
    if (rows.length !== ids.length) throw notFound('Etiketlenen kişi');
    return rows.map(({ id }) => id);
  }
}
