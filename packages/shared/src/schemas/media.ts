import { z } from 'zod';
import {
  blankToNull,
  blankToUndefined,
  hasNoNul,
  httpsUrlSchema,
  idSchema,
  NUL_MESSAGE,
  pageQuerySchema,
  reasonSchema,
} from './common.js';
import { slugSchema } from './event.js';

export const MEDIA_PHOTO_LIMIT = 6;
export const MEDIA_PHOTO_MAX_BYTES = 5 * 1024 * 1024;
export const MEDIA_PHOTOS_TOTAL_BYTES = 9 * 1024 * 1024;
export const MEDIA_VISIBILITIES = ['event', 'public'] as const;

const text = (max: number) => z.string().trim().min(1).max(max).refine(hasNoNul, NUL_MESSAGE);
const album = text(80);
function videoAddress(value: string) {
  const youtube = /^https:\/\/(?:www\.|m\.)?youtube\.com\/watch\?([^#]+)(?:#.*)?$/i.exec(value);
  const youtubeId = youtube?.[1]
    ?.split('&')
    .find((part) => part.startsWith('v='))
    ?.slice(2);
  const shortId =
    /^https:\/\/(?:youtu\.be\/|(?:www\.|m\.)?youtube\.com\/(?:shorts|live)\/)([\w-]{11})(?:[?#].*)?$/i.exec(
      value,
    )?.[1];
  const id = youtubeId ?? shortId;
  if (id && /^[\w-]{11}$/.test(id)) return `https://www.youtube.com/watch?v=${id}`;
  const vimeoId = /^https:\/\/(?:www\.)?vimeo\.com\/(\d+)\/?(?:[?#].*)?$/i.exec(value)?.[1];
  return vimeoId ? `https://vimeo.com/${vimeoId}` : undefined;
}

const video = httpsUrlSchema.transform((value, ctx) => {
  const address = videoAddress(value);
  if (address) return address;
  ctx.addIssue({ code: 'custom', message: 'Bir YouTube veya Vimeo video bağlantısı gir' });
  return z.NEVER;
});

export const mediaPostSchema = z.object({
  description: text(3000),
  album: z.preprocess(blankToNull, album.nullish()),
  teamId: z.preprocess(blankToNull, idSchema.nullish()),
  visibility: z.enum(MEDIA_VISIBILITIES),
  videoUrl: z.preprocess(blankToNull, video.nullish()),
});
export const mediaCreateSchema = mediaPostSchema.extend({
  taggedUserIds: z.array(idSchema).max(30).default([]),
});

export const mediaCommentSchema = z.object({ body: text(1000) });
export const mediaReasonSchema = z.object({ reason: reasonSchema });
export const mediaModerationSchema = mediaReasonSchema.extend({
  action: z.enum(['approve', 'hide', 'restore']),
});
export const mediaFeedQuerySchema = pageQuerySchema.extend({
  postId: idSchema.optional(),
  album: z.preprocess(blankToUndefined, album.optional()),
  teamId: z.preprocess(blankToUndefined, idSchema.optional()),
  date: z.preprocess(blankToUndefined, z.iso.date().optional()),
});
export const publicMediaQuerySchema = pageQuerySchema.extend({
  event: z.preprocess(blankToUndefined, slugSchema.optional()),
  year: z.preprocess(blankToUndefined, z.coerce.number().int().min(2000).max(2200).optional()),
});

export type MediaPostInput = z.output<typeof mediaPostSchema>;
export type MediaCreateInput = z.output<typeof mediaCreateSchema>;
export type MediaFeedQuery = z.output<typeof mediaFeedQuerySchema>;
export type PublicMediaQuery = z.output<typeof publicMediaQuerySchema>;
export type MediaModerationInput = z.output<typeof mediaModerationSchema>;

export interface MediaPhotoView {
  id: string;
  smallWidth: number;
  smallHeight: number;
  width: number;
  height: number;
}

export interface PublicMediaPost {
  id: string;
  description: string;
  album: string | null;
  videoUrl: string | null;
  createdAt: string;
  authorName: string;
  teamName: string | null;
  eventSlug: string;
  eventName: string;
  eventYear: number;
  photos: MediaPhotoView[];
  tags: { name: string }[];
}

export interface MediaPost extends PublicMediaPost {
  visibility: (typeof MEDIA_VISIBILITIES)[number];
  approved: boolean;
  hidden: boolean;
  mine: boolean;
  teamId: string | null;
  photoCount: number;
  photoStatuses: { id: string; status: string }[];
  tags: { name: string; mine: boolean }[];
  likes: number;
  liked: boolean;
  reported: boolean;
  comments: { id: string; body: string; name: string; mine: boolean }[];
}
