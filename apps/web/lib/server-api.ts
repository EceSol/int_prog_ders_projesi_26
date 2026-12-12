import 'server-only';
import type { EventRole, EventStatus, Page } from '@gamejam/shared';
import { headers } from 'next/headers';
import { cache } from 'react';
import { API_URL } from './config';

export interface Me {
  id: string;
  name: string;
  email: string;
  isAdmin: boolean;
  scope: 'full' | 'applicant';
  roles: {
    eventId: string;
    eventName: string;
    eventSlug: string;
    eventStatus: EventStatus;
    role: EventRole;
  }[];
}

export interface PublicEvent {
  slug: string;
  name: string;
  year: number;
  description: string | null;
  location: string | null;
  status: EventStatus;
}

/** Ziyaretçinin oturumunu ve IP'sini API'ye taşır; IP gitmezse hız sınırı bütün ziyaretçileri tek kişi sayar. */
async function get(path: string): Promise<Response> {
  const incoming = await headers();
  const forwarded = new Headers();
  for (const name of ['cookie', 'x-forwarded-for']) {
    const value = incoming.get(name);
    if (value) forwarded.set(name, value);
  }
  return fetch(`${API_URL}/api${path}`, { headers: forwarded, cache: 'no-store' });
}

async function read<T>(response: Response): Promise<T> {
  if (!response.ok) throw new Error(`API ${response.status}: ${new URL(response.url).pathname}`);
  return (await response.json()) as T;
}

/** Oturum yoksa null. Aynı istek içinde kaç kez çağrılırsa çağrılsın API'ye bir kez gider. */
export const getMe = cache(async (): Promise<Me | null> => {
  const response = await get('/me');
  return response.status === 401 ? null : read<Me>(response);
});

export const listPublicEvents = async () => read<Page<PublicEvent>>(await get('/events?pageSize=50'));

export interface PanelEvent {
  id: string;
  slug: string;
  name: string;
  year: number;
  status: EventStatus;
  /** Kişinin bu etkinlikteki rolleri; sistem yöneticisinde boş olabilir. */
  roles: EventRole[];
  isAdmin: boolean;
}

/** Kişinin göremediği, olmayan ya da bozuk kimlikli etkinlik için null: üçü dışarıdan ayırt edilmez. */
export const getPanelEvent = cache(async (eventId: string): Promise<PanelEvent | null> => {
  const response = await get(`/events/${encodeURIComponent(eventId)}`);
  if ([400, 401, 403, 404].includes(response.status)) return null;
  return read<PanelEvent>(response);
});

export type InvitationStatus = 'pending' | 'accepted' | 'declined' | 'expired' | 'revoked';

export interface InvitationDetail {
  id: string;
  eventId: string;
  eventName: string;
  eventSlug: string;
  eventStatus: EventStatus;
  fullName: string | null;
  category: 'programmer' | 'designer' | null;
  status: InvitationStatus;
  sentAt: string | null;
  expiresAt: string | null;
  respondedAt: string | null;
  needsActivation: boolean;
  signedInFully: boolean;
  participantStatus: 'active' | 'left' | 'cancelled' | null;
  attendanceThreshold: number;
  now: string;
}

/** Davet sayfası: oturum yoksa 'signin', başkasının ya da olmayan davet 'missing' (ikisi ayırt edilmez). */
export async function getInvitation(
  id: string,
): Promise<{ kind: 'ok'; invitation: InvitationDetail } | { kind: 'signin' } | { kind: 'missing' }> {
  const response = await get(`/invitations/${encodeURIComponent(id)}`);
  if (response.status === 401) return { kind: 'signin' };
  if ([400, 403, 404].includes(response.status)) return { kind: 'missing' };
  return { kind: 'ok', invitation: await read<InvitationDetail>(response) };
}

export interface MyInvitation {
  id: string;
  eventId: string;
  eventName: string;
  eventStatus: EventStatus;
  status: InvitationStatus;
  expiresAt: string | null;
}

/** Kişinin davetleri; panelde "yanıt bekleyen davetin var" satırı için. Yüklenemezse null (panel yine açılır). */
export async function listMyInvitations(): Promise<MyInvitation[] | null> {
  try {
    return await read<MyInvitation[]>(await get('/invitations'));
  } catch {
    return null;
  }
}

/** Bir okuma sonucu: veri, "yok ya da yetkin yok" (ikisi ayırt edilmez) ya da beklenmeyen hata. */
export type ApiRead<T> = { kind: 'ok'; data: T } | { kind: 'missing' } | { kind: 'error' };

/** Sayfa verisi için GET. Hata fırlatmaz: sayfa her sonucu açıkça gösterir. */
export async function getJson<T>(path: string): Promise<ApiRead<T>> {
  try {
    const response = await get(path);
    if (response.ok) return { kind: 'ok', data: (await response.json()) as T };
    return [400, 401, 403, 404].includes(response.status) ? { kind: 'missing' } : { kind: 'error' };
  } catch {
    return { kind: 'error' };
  }
}
