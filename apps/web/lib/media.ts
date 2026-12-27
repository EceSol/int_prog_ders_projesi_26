import type { MediaPost, Page } from '@gamejam/shared';

export interface MediaOptions {
  teams: { id: string; name: string }[];
  people: { id: string; name: string }[];
}
export interface MediaFeed extends Page<MediaPost> {
  manage: boolean;
  readOnly: boolean;
}
export interface MediaReport {
  id: string;
  postId: string;
  deleted: boolean;
  name: string;
  reason: string;
  createdAt: string;
}
export interface MediaArchiveEvent {
  slug: string;
  name: string;
  year: number;
}
export const mediaPath = (eventId: string) => `/events/${eventId}/media`;
