import 'server-only';
import type {
  ApplicationStatus,
  Category,
  EmailDeliveryView,
  EmailStatus,
  EmailTemplateInfo,
  EventRole,
  EventSettingsValues,
  EventStatus,
  FormFieldType,
  Page,
  PublicMediaPost,
  SPONSOR_SUPPORT_KINDS,
  ThemeTokens,
  UserStatus,
} from '@gamejam/shared';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { API_URL } from './config';
import {
  mediaPath,
  type MediaArchiveEvent,
  type MediaFeed,
  type MediaOptions,
  type MediaReport,
} from './media';
import type { Certificate, Feed, Registry, Verification, PublicNotice } from './communication';
import type {
  AwardsOverview,
  Ballot,
  EvaluationDetail,
  JuryOverview,
  MyEvaluation,
  PublicAwards,
} from './jury';
import type {
  ApplicationEvaluations,
  AssignmentDetail,
  CriteriaSetView,
  ListDetail,
  ListSummary,
  MyAssignments,
  SelectionOverview,
} from './selection';
import type { StageWindow } from './stages';

export interface Me {
  id: string;
  name: string;
  email: string;
  isAdmin: boolean;
  bio: string | null;
  phone: string | null;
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
export interface AccountRow {
  id: string;
  name: string;
  email: string;
  status: UserStatus;
  isAdmin: boolean;
}
export interface EventStaffRow extends Pick<AccountRow, 'id' | 'name' | 'email' | 'status'> {
  role: EventRole;
}

export const listAdminUsers = (query: URLSearchParams) =>
  getOrNotFound<Page<AccountRow>>('/admin/users?' + query);
export const getEventStaff = (id: string) => getOrNotFound<EventStaffRow[]>(selectionPath(id, '/staff'));

export const getMediaOptions = (id: string) => getOrNotFound<MediaOptions>(mediaPath(id) + '/options');
export const getMediaFeed = (id: string, query: URLSearchParams, moderation: boolean) =>
  getOrNotFound<MediaFeed>(mediaPath(id) + (moderation ? '/moderation?' : '?') + query);
export const getMediaReports = (id: string, page: number) =>
  getOrNotFound<Page<MediaReport>>(mediaPath(id) + '/reports?page=' + page);
export const getMediaWall = (id: string) => getOrNotFound<PublicMediaPost[]>(mediaPath(id) + '/wall');
export const getPublicMedia = (slug: string, page: number) =>
  getOrNotFound<Page<PublicMediaPost>>(
    `/public/events/${encodeURIComponent(slug)}/media?page=${page}&pageSize=8`,
  );
export const getMediaArchive = (query: URLSearchParams) =>
  getOrNotFound<Page<PublicMediaPost> & { events: MediaArchiveEvent[] }>('/public/media/archive?' + query);

export const getFeed = (id: string) => getOrNotFound<Feed>(selectionPath(id, '/announcements'));
export const getEmailDeliveries = (id: string, query: URLSearchParams) =>
  getOrNotFound<Page<EmailDeliveryView>>(selectionPath(id, '/emails?' + query));
export const getEmailTemplates = (id: string) =>
  getOrNotFound<EmailTemplateInfo[]>(selectionPath(id, '/emails/templates'));
export const getNotices = (slug: string) =>
  getOrNotFound<PublicNotice[]>(`/public/events/${encodeURIComponent(slug)}/announcements`);
export const getRegistry = (id: string) => getOrNotFound<Registry>(selectionPath(id, '/certificates'));
export const getMyCertificates = () => getOrNotFound<Certificate[]>('/certificates/mine');
export async function verifyCertificate(serial: string) {
  const response = await get(`/certificates/verify/${encodeURIComponent(serial)}`);
  return response.status === 404 ? null : read<Verification>(response);
}

export const getSelectionOverview = (eventId: string) =>
  getOrNotFound<SelectionOverview>(selectionPath(eventId, '/selection/overview'));

export const listCriteriaSets = (eventId: string, jury = false) =>
  getOrNotFound<CriteriaSetView[]>(selectionPath(eventId, jury ? '/jury/criteria-sets' : '/criteria-sets'));

export const getJuryOverview = (id: string) =>
  getOrNotFound<JuryOverview>(selectionPath(id, '/jury/overview'));
export const getAwards = (id: string) => getOrNotFound<AwardsOverview>(selectionPath(id, '/awards/overview'));
export const getMyEvaluations = (id: string) =>
  getOrNotFound<{ items: (MyEvaluation & { versionNumber: number })[] }>(selectionPath(id, '/jury/mine'));
export const getEvaluation = (id: string, evaluationId: string) =>
  getOrNotFound<EvaluationDetail>(selectionPath(id, `/jury/mine/${encodeURIComponent(evaluationId)}`));
export const getPublicAwards = (slug: string) =>
  getOrNotFound<PublicAwards>(`/public/events/${encodeURIComponent(slug)}/awards`);
export async function getBallot(slug: string) {
  const response = await get(`/voting/${encodeURIComponent(slug)}`);
  return MISSING.includes(response.status) ? null : read<Ballot>(response);
}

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
  logoFileId: string | null;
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
  sponsors: { name: string; tier: string; websiteUrl: string | null; logoFileId?: string | null }[];
  people: { name: string; role: EventRole }[];
  theme: ThemeTokens;
  themeImages?: { logoFileId: string | null; coverFileId: string | null; backgroundFileId: string | null };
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

export type CreativeInputKind = 'concept' | 'color' | 'sentence';

export interface CreativeInputTypeItem {
  id: string;
  kind: CreativeInputKind;
  label: string;
  count: number;
  maxLength: number;
  position: number;
}

export interface CreativeInputValue {
  typeId: string;
  slot: number;
  value: string;
}

/** Organizatörün girdi ekranı: türler, son tarih, her aktif katılımcının girdileri ve eksikleri. */
export interface CreativeInputsOverview {
  now: string;
  deadline: string | null;
  types: (CreativeInputTypeItem & { entered: number })[];
  participants: {
    participantId: string;
    fullName: string;
    category: Category;
    required: number;
    filled: number;
    complete: boolean;
    missing: { typeId: string; label: string; missing: number }[];
    values: CreativeInputValue[];
  }[];
  incomplete: number;
}

export async function getCreativeInputsOverview(eventId: string): Promise<CreativeInputsOverview | null> {
  const response = await get(`/events/${encodeURIComponent(eventId)}/creative-inputs`);
  if (MISSING.includes(response.status)) return null;
  return read<CreativeInputsOverview>(response);
}

/** Katılımcının kendi girdileri. Aktif katılımcı değilse (403) null. */
export interface MyCreativeInputs {
  now: string;
  deadline: string | null;
  /** Son tarih geçmediyse true. */
  open: boolean;
  types: (CreativeInputTypeItem & { values: CreativeInputValue[] })[];
}

export async function getMyCreativeInputs(eventId: string): Promise<MyCreativeInputs | null> {
  const response = await get(`/events/${encodeURIComponent(eventId)}/my/creative-inputs`);
  if (MISSING.includes(response.status)) return null;
  return read<MyCreativeInputs>(response);
}

export interface TeamLogo {
  fileId: string;
  /** Tarama sonucu: yalnızca 'clean' olan dosya gösterilir. */
  status: 'quarantined' | 'clean' | 'rejected' | 'scan_failed' | null;
}

export interface TeamMemberItem {
  participantId: string;
  fullName: string;
  category: Category;
  duty: string;
}

export interface TeamsOverview {
  now: string;
  rules: { teamCount: number; programmersPerTeam: number; designersPerTeam: number };
  roster: { total: number; programmers: number; designers: number };
  feasibility: {
    feasible: boolean;
    problems: string[];
    requiredProgrammers: number;
    requiredDesigners: number;
  };
  approved: boolean;
  preview: {
    id: string;
    version: number;
    seed: string;
    createdAt: string;
    /** Önizleme eskidiyse nedeni; onaylanamaz. */
    stale: string | null;
    teams: {
      number: number;
      members: { participantId: string; fullName: string; category: Category }[];
      programmers: number;
      designers: number;
    }[];
  } | null;
  teams: {
    id: string;
    number: number;
    name: string;
    bio: string;
    repositoryUrl: string | null;
    logo: TeamLogo | null;
    members: TeamMemberItem[];
    programmers: number;
    designers: number;
    short: { programmers: number; designers: number };
  }[];
  unassigned: { participantId: string; fullName: string; category: Category }[];
  generations: {
    id: string;
    version: number;
    status: 'preview' | 'approved' | 'discarded';
    seed: string;
    teamCount: number;
    createdAt: string;
    approvedAt: string | null;
    createdByName: string;
  }[];
  changes: {
    id: string;
    participantName: string;
    fromTeam: string | null;
    toTeam: string | null;
    reason: string;
    changedByName: string;
    createdAt: string;
  }[];
}

export async function getTeamsOverview(eventId: string): Promise<TeamsOverview | null> {
  const response = await get(`/events/${encodeURIComponent(eventId)}/teams`);
  if (MISSING.includes(response.status)) return null;
  return read<TeamsOverview>(response);
}

export interface MyTeam {
  now: string;
  me: string;
  team: {
    id: string;
    number: number;
    name: string;
    bio: string;
    repositoryUrl: string | null;
    logo: TeamLogo | null;
  };
  members: TeamMemberItem[];
  types: { id: string; kind: CreativeInputKind; label: string; count: number }[];
  inputs: (CreativeInputValue & { participantId: string })[];
}

/**
 * Katılımcının takım çalışma alanı. 'none': takımlar henüz kurulmamış ya da kişi bir takıma yerleşmemiş (404);
 * 'denied': aktif katılımcı değil (403), örneğin etkinlikten ayrılmış.
 */
export async function getMyTeam(
  eventId: string,
): Promise<{ kind: 'ok'; team: MyTeam } | { kind: 'none' } | { kind: 'denied' }> {
  const response = await get(`/events/${encodeURIComponent(eventId)}/my/team`);
  if (response.status === 404) return { kind: 'none' };
  if ([400, 401, 403].includes(response.status)) return { kind: 'denied' };
  return { kind: 'ok', team: await read<MyTeam>(response) };
}

// ---------------------------------------------------------------------------------------------
// Başvuru
// ---------------------------------------------------------------------------------------------

export type WindowStateName = 'unset' | 'not_open' | 'open' | 'closed';

/** Başvuru formundaki etkinlik seçimi: başvurusu açık ya da yeni kapanmış etkinlikler. */
export interface ApplicantEvent {
  id: string;
  slug: string;
  name: string;
  year: number;
  state: 'open' | 'closed';
  endsAt: string;
  emailDomains: string[];
}

export const listApplicantEvents = async () => read<ApplicantEvent[]>(await get('/applicant/open-events'));

export interface ApplicantOverview {
  email: string;
  name: string;
  applications: {
    eventId: string;
    eventName: string;
    eventSlug: string;
    year: number;
    eventStatus: EventStatus;
    status: ApplicationStatus;
    submittedAt: string | null;
    windowState: WindowStateName;
    endsAt: string | null;
  }[];
}

/** Oturum yoksa null. */
export async function getApplicantOverview(): Promise<ApplicantOverview | null> {
  const response = await get('/applicant/overview');
  return response.status === 401 ? null : read<ApplicantOverview>(response);
}

export interface FormFieldView {
  key: string;
  label: string;
  helpText: string;
  type: FormFieldType;
  required: boolean;
  options: string[];
}

export interface FacultyOption {
  id: string;
  name: string;
  departments: { id: string; name: string }[];
}

export interface ApplicationView {
  event: { id: string; slug: string; name: string; year: number; status: EventStatus };
  window: { state: WindowStateName; startsAt: string | null; endsAt: string | null; now: string };
  email: string;
  emailVerified: boolean;
  /** Adaya gösterilen durum; başvurusu yoksa null. */
  status: ApplicationStatus | null;
  application: {
    number: number;
    category: Category | null;
    fullName: string | null;
    studentNo: string | null;
    phone: string | null;
    facultyId: string | null;
    departmentId: string | null;
    classYear: number | null;
    gpa: number | null;
    githubUsername: string | null;
    portfolioUrl: string | null;
    experience: string | null;
    technologies: string[];
    motivation: string | null;
    extraAnswers: Record<string, unknown>;
    consentVersion: string | null;
    consentAt: string | null;
    submittedAt: string | null;
    updatedAt: string;
  } | null;
  /** Başvurma hakkı: yeni ve taslak başvuru için e-posta alan adı kuralı (boş liste kısıtsızdır). */
  eligibility: { blocked: boolean; domains: string[] };
  form: {
    versionId: string | null;
    /** Taslak başka bir form sürümünde kaydedilmiş: sorular güncellenmiş, aday gözden geçirmeli. */
    reviewNeeded: boolean;
    fields: FormFieldView[];
  };
  faculties: FacultyOption[];
  consent: { version: string; text: string };
  transcript: {
    id: string;
    name: string;
    sizeBytes: number;
    mimeType: string;
    status: 'quarantined' | 'clean' | 'rejected' | 'scan_failed';
    receivedAt: string;
  } | null;
  documentRequest: { reason: string; expiresAt: string } | null;
  can: { edit: boolean; submit: boolean; uploadTranscript: boolean; withdraw: boolean };
}

/** Taslak etkinlik ve olmayan etkinlik için null. */
export async function getApplicantApplication(eventId: string): Promise<ApplicationView | null> {
  const response = await get(`/applicant/events/${encodeURIComponent(eventId)}/application`);
  if (MISSING.includes(response.status)) return null;
  return read<ApplicationView>(response);
}

export interface ApplicationRow {
  id: string;
  number: number;
  status: ApplicationStatus;
  category: Category | null;
  fullName: string | null;
  email: string;
  studentNo: string | null;
  classYear: number | null;
  gpa: number | null;
  submittedAt: string | null;
  facultyName: string | null;
  departmentName: string | null;
  transcriptStatus: 'quarantined' | 'clean' | 'rejected' | 'scan_failed' | null;
  verified: boolean;
}

/** Yalnızca organizatöre açık: başkası için null, sayfa "bulunamadı" der. */
export async function listApplications(
  eventId: string,
  query: URLSearchParams,
): Promise<Page<ApplicationRow> | null> {
  const response = await get(`/events/${encodeURIComponent(eventId)}/applications?${query.toString()}`);
  if (MISSING.includes(response.status)) return null;
  return read<Page<ApplicationRow>>(response);
}

export interface ApplicationDetail {
  now: string;
  /** Başvurunun incelenen sürümü: karar isteği (doğrula, uygun değil) bunu ve transkriptin kimliğini geri gönderir. */
  revision: string;
  application: {
    id: string;
    number: number;
    status: ApplicationStatus;
    category: Category | null;
    fullName: string | null;
    studentNo: string | null;
    phone: string | null;
    email: string;
    facultyName: string | null;
    departmentName: string | null;
    classYear: number | null;
    gpa: number | null;
    githubUsername: string | null;
    portfolioUrl: string | null;
    experience: string | null;
    technologies: string[];
    motivation: string | null;
    consentVersion: string | null;
    consentAt: string | null;
    submittedAt: string | null;
    createdAt: string;
    updatedAt: string;
    studentVerifiedAt: string | null;
    studentVerifiedByName: string | null;
    verifiedFileId: string | null;
  };
  transcript: {
    id: string;
    name: string;
    sizeBytes: number;
    mimeType: string;
    status: 'quarantined' | 'clean' | 'rejected' | 'scan_failed';
    scanDetail: string | null;
    receivedAt: string;
  } | null;
  answers: { key: string; label: string; type: FormFieldType; value: unknown }[];
  history: {
    id: string;
    fromStatus: ApplicationStatus | null;
    toStatus: ApplicationStatus;
    reason: string | null;
    createdAt: string;
    actorName: string | null;
  }[];
  documentRequests: {
    id: string;
    reason: string;
    expiresAt: string;
    fulfilledAt: string | null;
    createdAt: string;
  }[];
  can: { verify: boolean; ineligible: boolean; requestDocument: boolean };
}

export async function getApplicationDetail(
  eventId: string,
  applicationId: string,
): Promise<ApplicationDetail | null> {
  const response = await get(
    `/events/${encodeURIComponent(eventId)}/applications/${encodeURIComponent(applicationId)}`,
  );
  if (MISSING.includes(response.status)) return null;
  return read<ApplicationDetail>(response);
}

export interface FormVersionItem {
  id: string;
  version: number;
  isActive: boolean;
  createdAt: string;
  applicationCount: number;
  fields: FormFieldView[];
}

export async function getApplicationForms(eventId: string): Promise<FormVersionItem[] | null> {
  const response = await get(`/events/${encodeURIComponent(eventId)}/application-form`);
  if (MISSING.includes(response.status)) return null;
  return read<FormVersionItem[]>(response);
}

// ---------------------------------------------------------------------------------------------
// Jam, oyun teslimi ve herkese açık oyunlar
// ---------------------------------------------------------------------------------------------

/** unset: takvim yok · upcoming: jam başlamadı · open: teslim açık · closed: son tarih geçti */
export type JamPhase = 'unset' | 'upcoming' | 'open' | 'closed';

export interface JamOverview {
  /** Veritabanının şimdiki zamanı. */
  now: string;
  schedule: { startsAt: string; submissionDeadline: string; rules: string } | null;
  phase: JamPhase;
  /** Katılımcının takımı ve takımının geçerli son tarihi (uzatma dahil); takımı yoksa null. */
  team: { id: string; name: string; number: number; deadline: string; extended: boolean } | null;
  /** Yalnızca organizatör görür. */
  extensions: {
    id: string;
    teamId: string | null;
    teamName: string | null;
    newDeadline: string;
    reason: string;
    createdAt: string;
    createdByName: string;
  }[];
  canManage: boolean;
}

export const getJamOverview = cache(async (eventId: string): Promise<JamOverview | null> => {
  const response = await get(`/events/${encodeURIComponent(eventId)}/jam`);
  if (MISSING.includes(response.status)) return null;
  return read<JamOverview>(response);
});

export interface JamTheme {
  now: string;
  revealAt: string | null;
  revealed: boolean;
  themeTitle: string | null;
  themeDescription: string | null;
}

export async function getJamTheme(eventId: string): Promise<JamTheme | null> {
  const response = await get(`/events/${encodeURIComponent(eventId)}/jam/theme`);
  if (MISSING.includes(response.status)) return null;
  return read<JamTheme>(response);
}

export type SubmissionState = 'submitted' | 'waiting' | 'late';
export type GameStatus = 'draft' | 'published' | 'unpublished';
export type GameVersionStatus = 'processing' | 'ready' | 'invalid';

export interface JamSubmissions {
  now: string;
  schedule: { startsAt: string; submissionDeadline: string } | null;
  phase: JamPhase;
  summary: { total: number; submitted: number; waiting: number; late: number };
  teams: {
    teamId: string;
    number: number;
    name: string;
    repositoryUrl: string | null;
    tasks: { done: number; total: number };
    latestDevlogAt: string | null;
    openTickets: number;
    deadline: string | null;
    extended: boolean;
    state: SubmissionState;
    /** Teslim, genel son tarihten sonra takıma verilen ek süre içinde yapıldı. */
    viaExtension: boolean;
    game: { id: string; title: string; status: GameStatus } | null;
    versionCount: number;
    latest: { version: number; status: GameVersionStatus; submittedAt: string } | null;
    finalVersion: number | null;
    publishedVersion: number | null;
  }[];
}

export async function getJamSubmissions(eventId: string): Promise<JamSubmissions | null> {
  const response = await get(`/events/${encodeURIComponent(eventId)}/jam/submissions`);
  if (MISSING.includes(response.status)) return null;
  return read<JamSubmissions>(response);
}

export interface GameVersionView {
  id: string;
  version: number;
  status: GameVersionStatus;
  /** Sürüm geçersizse nedeni (zip reddedildi, tarama zararlı buldu). */
  statusDetail: string | null;
  kind: 'html5' | 'link';
  downloadUrl: string | null;
  isPlayableInBrowser: boolean;
  notes: string;
  isFinal: boolean;
  isPublished: boolean;
  submittedAt: string;
  submittedByName: string;
}

export interface GameView {
  id: string;
  slug: string;
  title: string;
  description: string;
  genre: string;
  engine: string;
  technologies: string[];
  videoUrl: string | null;
  sourceUrl: string | null;
  instructions: string;
  status: GameStatus;
  publishedAt: string | null;
  screenshots: { fileId: string; position: number; status: string }[];
  versions: GameVersionView[];
  members: { name: string; category: Category; duty: string }[];
}

export interface TeamGameData {
  now: string;
  phase: JamPhase;
  schedule: { startsAt: string; submissionDeadline: string } | null;
  team: { id: string; name: string; number: number; deadline: string | null; extended: boolean } | null;
  game: GameView | null;
  limits: { maxScreenshots: number; maxVersions: number; maxBuildBytes: number };
  /** Yalnızca ekranın kullanışlı olması için ipucu: asıl denetim yazma uçlarında yapılır. */
  can: { edit: boolean; submit: boolean };
}

export async function getTeamGame(eventId: string): Promise<TeamGameData | null> {
  const response = await get(`/events/${encodeURIComponent(eventId)}/game`);
  if (MISSING.includes(response.status)) return null;
  return read<TeamGameData>(response);
}

export interface OrganizerGameData {
  now: string;
  team: { id: string; name: string; number: number } | null;
  deadline: string | null;
  game: GameView;
}

export async function getOrganizerGame(eventId: string, gameId: string): Promise<OrganizerGameData | null> {
  const response = await get(`/events/${encodeURIComponent(eventId)}/games/${encodeURIComponent(gameId)}`);
  if (MISSING.includes(response.status)) return null;
  return read<OrganizerGameData>(response);
}

export interface PublicGameList {
  event: { slug: string; name: string; year: number };
  games: {
    slug: string;
    title: string;
    genre: string;
    engine: string;
    teamName: string;
    playable: boolean;
    coverFileId: string | null;
  }[];
}

export async function getPublicGames(slug: string): Promise<PublicGameList | null> {
  const response = await get(`/public/events/${encodeURIComponent(slug)}/games`);
  if (MISSING.includes(response.status)) return null;
  return read<PublicGameList>(response);
}

export interface PublicGame {
  event: { slug: string; name: string; year: number };
  team: { name: string; number: number };
  game: {
    slug: string;
    title: string;
    description: string;
    genre: string;
    engine: string;
    technologies: string[];
    videoUrl: string | null;
    sourceUrl: string | null;
    instructions: string;
    publishedAt: string | null;
  };
  version: {
    id: string;
    version: number;
    submittedAt: string;
    downloadUrl: string | null;
    /** Tarayıcıda oynanıyorsa oyunun giriş sayfası (/oyunlar/…); aksi halde null. */
    playUrl: string | null;
  };
  screenshots: { fileId: string }[];
  /** Adlar maskelidir (herkese açık sayfada kişisel veri gösterilmez). */
  members: { name: string; category: Category; duty: string }[];
}

export async function getPublicGame(slug: string, gameSlug: string): Promise<PublicGame | null> {
  const response = await get(
    `/public/events/${encodeURIComponent(slug)}/games/${encodeURIComponent(gameSlug)}`,
  );
  if (MISSING.includes(response.status)) return null;
  return read<PublicGame>(response);
}
