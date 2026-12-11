import { CONSENT } from '@gamejam/shared';
import { and, eq, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import {
  applications,
  departments,
  eventSettings,
  eventStages,
  faculties,
} from '../../src/db/schema/index.js';
import { TokensService } from '../../src/modules/auth/tokens.service.js';
import { FilesProcessor } from '../../src/modules/files/files.processor.js';
import type { TestApp, TestClient } from './app.js';

export const DOMAIN = 'ogr.ornek.test';
export const PDF = Buffer.from('%PDF-1.4\n1 0 obj << >> endobj\ntrailer << >>\n%%EOF\n');

/** Başvuru formundaki fakülte ve bölüm seçimi için iki fakülte. */
export async function createCampus(t: TestApp) {
  const [faculty, otherFaculty] = await t.db
    .insert(faculties)
    .values([{ name: `Mühendislik ${randomUUID()}` }, { name: `Fen-Edebiyat ${randomUUID()}` }])
    .returning();
  const [department, otherDepartment] = await t.db
    .insert(departments)
    .values([
      { facultyId: faculty!.id, name: 'Bilgisayar Mühendisliği' },
      { facultyId: otherFaculty!.id, name: 'Matematik' },
    ])
    .returning();
  return {
    facultyId: faculty!.id,
    departmentId: department!.id,
    otherFacultyId: otherFaculty!.id,
    otherDepartmentId: otherDepartment!.id,
  };
}
export type Campus = Awaited<ReturnType<typeof createCampus>>;

export type WindowKind = 'open' | 'closed' | 'upcoming' | 'none';

/**
 * Başvuru aşaması kurulur: open şimdi açık, closed 1 saniye önce kapandı, upcoming yarın açılır.
 * Zamanlar veritabanının saatinden verilir: testle sunucu arasında saat farkı olmaz.
 */
export async function setWindow(t: TestApp, eventId: string, kind: Exclude<WindowKind, 'none'>) {
  const { startsAt, endsAt } = {
    open: { startsAt: sql`now() - interval '1 day'`, endsAt: sql`now() + interval '7 days'` },
    closed: { startsAt: sql`now() - interval '2 days'`, endsAt: sql`now() - interval '1 second'` },
    upcoming: { startsAt: sql`now() + interval '1 day'`, endsAt: sql`now() + interval '8 days'` },
  }[kind];
  await t.db
    .insert(eventStages)
    .values({ eventId, stage: 'application', startsAt, endsAt })
    .onConflictDoUpdate({ target: [eventStages.eventId, eventStages.stage], set: { startsAt, endsAt } });
}

export async function openEvent(
  t: TestApp,
  options: { status?: 'draft' | 'published' | 'archived'; domains?: string[]; window?: WindowKind } = {},
) {
  const event = await t.createEvent({ status: options.status ?? 'published' });
  await t.db
    .update(eventSettings)
    .set({ allowedEmailDomains: options.domains ?? [DOMAIN] })
    .where(eq(eventSettings.eventId, event.id));
  const window = options.window ?? 'open';
  if (window !== 'none') await setWindow(t, event.id, window);
  return event;
}

/** Başvuru oturumu açılmış aday: e-posta bağlantısındaki jeton gerçek giriş ucundan geçirilir. */
export async function applicant(t: TestApp, email = `${randomUUID()}@${DOMAIN}`) {
  const user = await t.createUser({ status: 'pending', email });
  const { token } = await t.app.get(TokensService).issue(t.db, user.id, 'applicant_sign_in');
  const client = t.client();
  const response = await client.post('/api/auth/sign-in/applicant', { token });
  if (response.status !== 200) throw new Error(`Başvuru girişi başarısız: ${response.status}`);
  return { user, client };
}

export async function organizer(t: TestApp, eventId: string) {
  const user = await t.createUser();
  await t.grant(user.id, eventId, 'organizer');
  return { user, client: await t.signIn(user) };
}

/** Geçerli bir taslak. Öğrenci numarası her seferinde farklıdır (etkinlik başına tek başvuru kısıtı). */
export function draftBody(campus: Campus, overrides: Record<string, unknown> = {}) {
  return {
    category: 'programmer',
    fullName: 'Ece Örnek',
    studentNo: `2023-${randomUUID().replaceAll('-', '').slice(0, 8)}`,
    phone: '0555 123 45 67',
    facultyId: campus.facultyId,
    departmentId: campus.departmentId,
    classYear: 3,
    gpa: '3,10',
    githubUsername: 'ece-ornek',
    consentVersion: CONSENT.version,
    ...overrides,
  };
}

export const scan = (t: TestApp, fileId: string) =>
  t.app.get(FilesProcessor).process({ fileId }, { isLast: false });

export const applicationOf = async (t: TestApp, eventId: string, applicantId: string) =>
  (
    await t.db
      .select()
      .from(applications)
      .where(and(eq(applications.eventId, eventId), eq(applications.applicantId, applicantId)))
  )[0];

/** Veritabanı saati verilen ana gelene kadar bekler (en çok 15 sn). */
export async function waitUntilPast(t: TestApp, eventId: string) {
  for (let attempt = 0; attempt < 75; attempt++) {
    const { rows } = await t.db.execute<{ passed: boolean }>(
      sql`select clock_timestamp() > ends_at as passed from event_stages where event_id = ${eventId} and stage = 'application'`,
    );
    if (rows[0]?.passed) return;
    await sleep(200);
  }
  throw new Error('Son tarih geçmedi');
}

export const applicationBase = (eventId: string) => `/api/applicant/events/${eventId}/application`;

/**
 * Aday ekranının gönderme isteği: ekranda görülen form sürümünü (etkin sürüm yoksa null) taşır. Sürüm, adayın
 * görünümünden okunur; `overrides` eski ya da yanlış sürümü denemek içindir.
 */
export async function submitOf(client: TestClient, base: string, overrides: Record<string, unknown> = {}) {
  const view = await client.get(base);
  return client.post(`${base}/submit`, { formVersionId: view.body?.form?.versionId ?? null, ...overrides });
}

/**
 * Organizatörün ekranı: detay cevabındaki incelenen dosya ve başvuru sürümü. Karar isteği bunları geri gönderir;
 * transkripti olmayan başvuruda dosya yerine rastgele bir kimlik gider (istek biçimi geçerli kalsın diye).
 */
export async function reviewedOf(client: TestClient, eventId: string, applicationId: string) {
  const detail = await client.get(`/api/events/${eventId}/applications/${applicationId}`);
  return { fileId: detail.body?.transcript?.id ?? randomUUID(), revision: detail.body?.revision ?? 'yok' };
}

export async function verifyOf(
  client: TestClient,
  eventId: string,
  applicationId: string,
  overrides: Record<string, unknown> = {},
) {
  return client.post(`/api/events/${eventId}/applications/${applicationId}/verify`, {
    ...(await reviewedOf(client, eventId, applicationId)),
    ...overrides,
  });
}

export async function ineligibleOf(
  client: TestClient,
  eventId: string,
  applicationId: string,
  body: Record<string, unknown>,
) {
  return client.post(`/api/events/${eventId}/applications/${applicationId}/ineligible`, {
    ...(await reviewedOf(client, eventId, applicationId)),
    ...body,
  });
}

/** Taslağı doldurur, transkripti yükleyip taratır ve gönderir; başvuru "gönderildi" durumunda döner. */
export async function submitApplication(
  t: TestApp,
  campus: Campus,
  eventId: string,
  overrides: Record<string, unknown> = {},
) {
  const who = await applicant(t);
  const base = applicationBase(eventId);
  const saved = await who.client.patch(base, draftBody(campus, overrides));
  if (saved.status !== 200) throw new Error(`Taslak kaydedilemedi: ${JSON.stringify(saved.body)}`);
  const upload = await who.client.upload(`${base}/transcript`, { name: 'transkript.pdf', content: PDF });
  if (upload.status !== 201) throw new Error(`Transkript yüklenemedi: ${JSON.stringify(upload.body)}`);
  const fileId: string = upload.body.transcript.id;
  await scan(t, fileId);
  const submit = await submitOf(who.client, base);
  if (submit.status !== 200) throw new Error(`Başvuru gönderilemedi: ${JSON.stringify(submit.body)}`);
  const application = (await applicationOf(t, eventId, who.user.id))!;
  return { ...who, base, fileId, applicationId: application.id };
}
