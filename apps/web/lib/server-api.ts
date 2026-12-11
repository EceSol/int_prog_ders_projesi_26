import 'server-only';
import type {
  Category,
  EmailStatus,
  EventRole,
  EventSettingsValues,
  EventStatus,
  Page,
  SPONSOR_SUPPORT_KINDS,
  ThemeTokens,
} from '@gamejam/shared';
import { headers } from 'next/headers';
import { cache } from 'react';
import { API_URL } from './config';
import type { StageWindow } from './stages';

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
  /** Girilmiş aşamalar, sıralı. Takvim henüz girilmediyse boştur. */
  stages: StageWindow[];
  /** Veritabanının şimdiki zamanı: aşamaların nerede olduğu tarayıcı saatine göre değil buna göre bulunur. */
  now: string;
}

const MISSING = [400, 401, 403, 404];

/** Kişinin göremediği, olmayan ya da bozuk kimlikli etkinlik için null: üçü dışarıdan ayırt edilmez. */
export const getPanelEvent = cache(async (eventId: string): Promise<PanelEvent | null> => {
  const response = await get(`/events/${encodeURIComponent(eventId)}`);
  if (MISSING.includes(response.status)) return null;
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

export type ParticipantStatus = 'active' | 'left' | 'cancelled';

/** Organizatörün kabul ekranı: kontenjan, davetler, yedek listesi ve katılımcılar. */
export interface AdmissionOverview {
  now: string;
  settings: {
    selectionResultsAt: string | null;
    invitationHours: number;
    minResponseHours: number;
    autoInviteWaitlist: boolean;
    waitlistCutoff: string | null;
    lastResponse: string | null;
    waitlistOpen: boolean;
  };
  finalList: { id: string; version: number; finalizedAt: string | null; publishedAt: string | null } | null;
  publishedAt: string | null;
  quotas: {
    category: Category;
    capacity: number;
    occupied: number;
    confirmed: number;
    pending: number;
    waitlisted: number;
  }[];
  invitations: {
    id: string;
    applicationId: string;
    fullName: string;
    category: Category | null;
    status: InvitationStatus;
    attempt: number;
    sentAt: string | null;
    expiresAt: string | null;
    respondedAt: string | null;
    createdAt: string;
    mail: { status: EmailStatus; lastError: string | null } | null;
  }[];
  waitlist: {
    applicationId: string;
    fullName: string;
    category: Category;
    rank: number;
    status: 'waitlisted' | 'expired' | 'selected';
  }[];
  participants: {
    id: string;
    applicationId: string;
    fullName: string;
    category: Category;
    status: ParticipantStatus;
    confirmedAt: string;
    endedAt: string | null;
  }[];
}

export async function getAdmissionOverview(eventId: string): Promise<AdmissionOverview | null> {
  const response = await get(`/events/${encodeURIComponent(eventId)}/admission`);
  if ([400, 401, 403, 404].includes(response.status)) return null;
  return read<AdmissionOverview>(response);
}

/** Ayar satırının JSON hali: tarihler metin, dosya kotaları megabayttır. */
export type EventSettingsData = {
  [Key in keyof EventSettingsValues]: EventSettingsValues[Key] extends Date | null
    ? string | null
    : EventSettingsValues[Key];
};

export interface SettingsOverview {
  event: {
    id: string;
    slug: string;
    name: string;
    year: number;
    description: string;
    location: string;
    contactEmail: string | null;
    rules: string;
    status: EventStatus;
    publishedAt: string | null;
    archivedAt: string | null;
  };
  stages: StageWindow[];
  quotas: { category: Category; capacity: number; waitlistCapacity: number; occupied: number }[];
  settings: EventSettingsData;
  /** Seçim listesi kesinleştiyse başvuru tarihleri değişmez. */
  selectionListFinal: boolean;
  now: string;
}

/** Ayarlar yalnızca organizatöre (ve yöneticiye) açık: başkası için null, sayfa "bulunamadı" der. */
export const getSettingsOverview = cache(async (eventId: string): Promise<SettingsOverview | null> => {
  const response = await get(`/events/${encodeURIComponent(eventId)}/settings-overview`);
  if (MISSING.includes(response.status)) return null;
  return read<SettingsOverview>(response);
});

export interface ThemeVersionItem {
  id: string;
  version: number;
  tokens: ThemeTokens;
  logoFileId: string | null;
  coverFileId: string | null;
  backgroundFileId: string | null;
  createdAt: string;
  createdByName: string | null;
  active: boolean;
}

export const getThemes = cache(async (eventId: string) => {
  const response = await get(`/events/${encodeURIComponent(eventId)}/themes`);
  return read<{ activeId: string | null; items: ThemeVersionItem[] }>(response);
});

export interface FaqItem {
  id: string;
  question: string;
  answer: string;
  position: number;
}

export const getFaqs = async (eventId: string) =>
  read<FaqItem[]>(await get(`/events/${encodeURIComponent(eventId)}/faqs`));

export interface SponsorItem {
  id: string;
  name: string;
  tier: string;
  websiteUrl: string | null;
  supportKind: (typeof SPONSOR_SUPPORT_KINDS)[number];
  /** Kuruş. Yalnızca organizatörün gördüğü listede gelir. */
  amountKurus: number | null;
  supportNote: string;
  position: number;
}

export const getSponsors = async (eventId: string) =>
  read<SponsorItem[]>(await get(`/events/${encodeURIComponent(eventId)}/sponsors`));

export interface AdminEvent {
  id: string;
  slug: string;
  name: string;
  year: number;
  status: EventStatus;
  publishedAt: string | null;
  createdAt: string;
}

/** Yönetici sayfasının listesi. Yönetici değilse API 403 verir ve null döner. */
export async function listAdminEvents(query: URLSearchParams): Promise<Page<AdminEvent> | null> {
  const response = await get(`/admin/events?${query.toString()}`);
  if (response.status === 403) return null;
  return read<Page<AdminEvent>>(response);
}

/** Herkese açık etkinlik sayfasının verisi. Kişisel veri, sponsor tutarı ve iç kimlik içermez. */
export interface SiteData {
  slug: string;
  name: string;
  year: number;
  status: EventStatus;
  description: string;
  location: string;
  contactEmail: string | null;
  rules: string;
  stages: StageWindow[];
  quotas: { category: Category; capacity: number }[];
  faqs: { question: string; answer: string }[];
  sponsors: { name: string; tier: string; websiteUrl: string | null }[];
  people: { name: string; role: EventRole }[];
  theme: ThemeTokens;
  now: string;
}

/** Taslak ve olmayan etkinlik için null (ikisi aynı cevabı verir). */
export const getPublicSite = cache(async (slug: string): Promise<SiteData | null> => {
  const response = await get(`/public/events/${encodeURIComponent(slug)}`);
  if (response.status === 404) return null;
  return read<SiteData>(response);
});

/** Yalnızca tema: etkinlik sayfasının stil dosyası için. */
export async function getPublicTheme(slug: string): Promise<ThemeTokens | null> {
  const response = await get(`/public/events/${encodeURIComponent(slug)}/theme`);
  if (response.status === 404) return null;
  return read<ThemeTokens>(response);
}

export async function getPreview(eventId: string): Promise<SiteData | null> {
  const response = await get(`/events/${encodeURIComponent(eventId)}/preview`);
  if (MISSING.includes(response.status)) return null;
  return read<SiteData>(response);
}
