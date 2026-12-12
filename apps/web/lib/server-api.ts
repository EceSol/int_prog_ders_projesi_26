import 'server-only';
import type { EventRole, EventStatus, Page } from '@gamejam/shared';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { API_URL } from './config';
import type {
  ApplicationEvaluations,
  AssignmentDetail,
  CriteriaSetView,
  ListDetail,
  ListSummary,
  MyAssignments,
  SelectionOverview,
} from './selection';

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

/** Arşivdeki etkinlikte seçim ekranları yalnızca okunur; API zaten her yazmayı reddeder, ekran da düğmeyi göstermez. */
export async function isEventArchived(eventId: string): Promise<boolean> {
  return (await getPanelEvent(eventId))?.status === 'archived';
}

/** Yetkisiz, olmayan ya da bozuk kimlikli kayıt "bulunamadı" sayfasına gider; diğer hatalar hata sayfasına düşer. */
async function getOrNotFound<T>(path: string): Promise<T> {
  const response = await get(path);
  if ([400, 401, 403, 404].includes(response.status)) notFound();
  return read<T>(response);
}

const selectionPath = (eventId: string, rest: string) => `/events/${encodeURIComponent(eventId)}${rest}`;

export const getSelectionOverview = (eventId: string) =>
  getOrNotFound<SelectionOverview>(selectionPath(eventId, '/selection/overview'));

export const listCriteriaSets = (eventId: string) =>
  getOrNotFound<CriteriaSetView[]>(selectionPath(eventId, '/criteria-sets'));

export const listMyAssignments = (eventId: string) =>
  getOrNotFound<MyAssignments>(selectionPath(eventId, '/assignments/mine'));

export const getAssignment = (eventId: string, assignmentId: string) =>
  getOrNotFound<AssignmentDetail>(selectionPath(eventId, `/assignments/${encodeURIComponent(assignmentId)}`));

export const listSelectionLists = (eventId: string) =>
  getOrNotFound<ListSummary[]>(selectionPath(eventId, '/selection-lists'));

export const getSelectionList = (eventId: string, listId: string) =>
  getOrNotFound<ListDetail>(selectionPath(eventId, `/selection-lists/${encodeURIComponent(listId)}`));

/** Öteki değerlendirmeler yardımcı bilgidir: alınamazsa sayfa açılmaya devam eder, bu yüzden hata fırlatmaz. */
export async function getApplicationEvaluations(
  eventId: string,
  applicationId: string,
): Promise<ApplicationEvaluations | null> {
  try {
    const response = await get(
      selectionPath(eventId, `/applications/${encodeURIComponent(applicationId)}/evaluations`),
    );
    if (!response.ok) return null;
    return (await response.json()) as ApplicationEvaluations;
  } catch {
    // Bağlantı kopması ya da okunamayan cevap da "alınamadı" sayılır; kişinin kendi puanları yine görünür.
    return null;
  }
}
