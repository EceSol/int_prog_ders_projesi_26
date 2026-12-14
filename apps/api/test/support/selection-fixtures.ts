import type { ApplicationStatus, Category } from '@gamejam/shared';
import { eq } from 'drizzle-orm';
import { randomInt, randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import {
  applications,
  categoryQuotas,
  criteria,
  criteriaSets,
  departments,
  evaluatorAssignments,
  eventSettings,
  eventStages,
  faculties,
  files,
  invitations,
  users,
} from '../../src/db/schema/index.js';
import type { TestApp, TestClient } from './app.js';

/** Aday seçimi testlerinin ortak hazırlıkları. Başvuru modülü başka yerde yazılıyor; başvurular doğrudan veritabanına eklenir. */

const hours = (count: number) => new Date(Date.now() + count * 60 * 60 * 1000);

const faculty = new WeakMap<TestApp, Promise<{ facultyId: string; departmentId: string }>>();

/** Her test uygulaması için tek fakülte ve bölüm. */
function facultyAndDepartment(t: TestApp) {
  let existing = faculty.get(t);
  if (!existing) {
    existing = (async () => {
      const [row] = await t.db
        .insert(faculties)
        .values({ name: `Fakülte ${randomUUID()}` })
        .returning({ id: faculties.id });
      const [department] = await t.db
        .insert(departments)
        .values({ facultyId: row!.id, name: 'Bilgisayar Mühendisliği' })
        .returning({ id: departments.id });
      return { facultyId: row!.id, departmentId: department!.id };
    })();
    faculty.set(t, existing);
  }
  return existing;
}

export interface ApplicationFixture {
  id: string;
  number: number;
  userId: string;
  studentNo: string;
}

export interface ApplicationOptions {
  status?: ApplicationStatus;
  category?: Category;
  classYear?: number;
  gpa?: number;
  studentNo?: string;
  fullName?: string;
  githubUsername?: string | null;
  portfolioUrl?: string | null;
  submittedAt?: Date;
  email?: string;
}

/**
 * İstenen durumda, kısıtları (applications_complete_check, applications_verified_check) sağlayan tam dolu başvuru.
 * 'verified' ve sonrası için öğrenci doğrulaması, o anki transkript dosyasına bağlı yazılır.
 */
export async function createApplication(
  t: TestApp,
  eventId: string,
  options: ApplicationOptions = {},
): Promise<ApplicationFixture> {
  const { facultyId, departmentId } = await facultyAndDepartment(t);
  const status = options.status ?? 'in_review';
  const userId = randomUUID();
  const email = options.email ?? `${userId}@ogrenci.test`;
  await t.db
    .insert(users)
    .values({ id: userId, email, name: options.fullName ?? 'Aday Kişi', status: 'pending' });
  const [file] = await t.db
    .insert(files)
    .values({
      eventId,
      ownerId: userId,
      purpose: 'transcript',
      area: 'private',
      status: 'clean',
      originalName: 'transkript.pdf',
      storageKey: `test/${randomUUID()}`,
      mimeType: 'application/pdf',
      sizeBytes: 1024,
      sha256: 'a'.repeat(64),
      receivedAt: new Date(),
    })
    .returning({ id: files.id });
  const studentNo = options.studentNo ?? String(randomInt(10_000_000, 99_999_999));
  const verified = !['draft', 'submitted', 'ineligible', 'withdrawn'].includes(status);
  const [application] = await t.db
    .insert(applications)
    .values({
      eventId,
      applicantId: userId,
      status,
      category: options.category ?? 'programmer',
      fullName: options.fullName ?? 'Aday Kişi',
      studentNo,
      phone: '5550000000',
      email,
      facultyId,
      departmentId,
      classYear: options.classYear ?? 1,
      gpa: options.gpa ?? 3,
      transcriptFileId: file!.id,
      githubUsername: options.githubUsername === undefined ? null : options.githubUsername,
      portfolioUrl: options.portfolioUrl ?? null,
      experience: 'Küçük oyun projeleri yaptı.',
      technologies: ['C#', 'Unity'],
      motivation: 'Takım çalışmasını öğrenmek istiyor.',
      consentVersion: 'test-1',
      consentAt: new Date(),
      submittedAt: options.submittedAt ?? new Date(),
      ...(verified ? { studentVerifiedAt: new Date(), verifiedFileId: file!.id } : {}),
    })
    .returning({ id: applications.id, number: applications.number });
  return { id: application!.id, number: application!.number, userId, studentNo };
}

export async function createInvitation(
  t: TestApp,
  eventId: string,
  applicationId: string,
  options: { sent: boolean; status?: 'pending' | 'accepted' | 'declined' | 'expired' | 'revoked' },
) {
  await t.db.insert(invitations).values({
    eventId,
    applicationId,
    status: options.status ?? 'expired',
    sentAt: options.sent ? new Date() : null,
  });
}

/** Başvuru aşaması: 'ended' bitmiş, 'open' sürüyor, 'none' hiç tanımlı değil. */
export async function setApplicationStage(t: TestApp, eventId: string, stage: 'ended' | 'open' | 'none') {
  await t.db.delete(eventStages).where(eq(eventStages.eventId, eventId));
  if (stage === 'none') return;
  await t.db.insert(eventStages).values({
    eventId,
    stage: 'application',
    startsAt: hours(stage === 'ended' ? -240 : -24),
    endsAt: hours(stage === 'ended' ? -1 : 24),
  });
}

export const DEFAULT_CRITERIA = [
  { name: 'Teknik beceri', minScore: 0, maxScore: 10, weight: 60 },
  { name: 'Motivasyon', minScore: 0, maxScore: 10, weight: 40 },
];

export interface CriteriaFixture {
  id: string;
  criteria: { id: string; name: string; minScore: number; maxScore: number; weight: number }[];
}

export async function createCriteriaSet(
  t: TestApp,
  eventId: string,
  options: {
    status?: 'draft' | 'active' | 'retired';
    version?: number;
    criteria?: { name: string; minScore: number; maxScore: number; weight: number }[];
  } = {},
): Promise<CriteriaFixture> {
  const [set] = await t.db
    .insert(criteriaSets)
    .values({
      eventId,
      kind: 'selection',
      version: options.version ?? 1,
      status: options.status ?? 'active',
    })
    .returning({ id: criteriaSets.id });
  const rows = await t.db
    .insert(criteria)
    .values(
      (options.criteria ?? DEFAULT_CRITERIA).map((criterion, position) => ({
        ...criterion,
        eventId,
        setId: set!.id,
        position,
      })),
    )
    .returning();
  return {
    id: set!.id,
    criteria: rows
      .sort((a, b) => a.position - b.position)
      .map(({ id, name, minScore, maxScore, weight }) => ({ id, name, minScore, maxScore, weight })),
  };
}

/**
 * Taslağı ekranın yaptığı gibi etkinleştirir: önce ekranda görülen sürüm bilgisini okur, onu gönderir.
 * `revision` verilirse o gönderilir (bayat ya da uydurma sürüm denemek için).
 */
export async function activateSet(client: TestClient, eventId: string, setId: string, revision?: string) {
  let seen = revision;
  if (seen === undefined) {
    const sets = await client.get(`/api/events/${eventId}/criteria-sets`);
    const found = Array.isArray(sets.body)
      ? (sets.body as { id: string; revision: string }[]).find((set) => set.id === setId)
      : undefined;
    seen = found?.revision ?? 'bilinmiyor';
  }
  return client.post(`/api/events/${eventId}/criteria-sets/${setId}/activate`, { revision: seen });
}

export interface SelectionWorld {
  event: { id: string };
  set: CriteriaFixture;
  organizers: { id: string; email: string; client: TestClient }[];
}

/**
 * Seçime hazır etkinlik: ayarlar, kontenjan, bitmiş başvuru aşaması, aktif ölçüt kümesi ve organizatörler.
 * `settings` etkinlik ayarlarını (eşik, öncelik puanı vb.) ezer.
 */
export async function setupSelection(
  t: TestApp,
  options: {
    organizers?: number;
    required?: number;
    capacity?: { programmer: [number, number]; designer: [number, number] };
    settings?: Partial<typeof eventSettings.$inferInsert>;
  } = {},
): Promise<SelectionWorld> {
  const event = await t.createEvent();
  await t.db
    .update(eventSettings)
    .set({ evaluatorsPerApplication: options.required ?? 2, ...options.settings })
    .where(eq(eventSettings.eventId, event.id));
  const capacity = options.capacity ?? { programmer: [2, 1], designer: [1, 1] };
  await t.db.insert(categoryQuotas).values([
    {
      eventId: event.id,
      category: 'programmer',
      capacity: capacity.programmer[0],
      waitlistCapacity: capacity.programmer[1],
    },
    {
      eventId: event.id,
      category: 'designer',
      capacity: capacity.designer[0],
      waitlistCapacity: capacity.designer[1],
    },
  ]);
  await setApplicationStage(t, event.id, 'ended');
  const set = await createCriteriaSet(t, event.id);
  const organizers = [];
  for (let index = 0; index < (options.organizers ?? 2); index++) {
    const user = await t.createUser();
    await t.grant(user.id, event.id, 'organizer');
    organizers.push({ ...user, client: await t.signIn(user) });
  }
  return { event, set, organizers };
}

/** Bir organizatörün bir başvurudaki atama kimliği (veritabanından). */
export async function assignmentOf(t: TestApp, applicationId: string, evaluatorId: string, setId?: string) {
  const rows = await t.db
    .select()
    .from(evaluatorAssignments)
    .where(eq(evaluatorAssignments.applicationId, applicationId));
  return rows.find((row) => row.evaluatorId === evaluatorId && (!setId || row.criteriaSetId === setId));
}

/** Bütün ölçütlere aynı puanı verip gönderir (API üzerinden). */
export async function submitScores(
  client: TestClient,
  eventId: string,
  assignmentId: string,
  set: CriteriaFixture,
  score: number | Record<string, number>,
  note = '',
) {
  const scores = Object.fromEntries(
    set.criteria.map((criterion) => [
      criterion.id,
      typeof score === 'number' ? score : (score[criterion.name] ?? 0),
    ]),
  );
  return client.post(`/api/events/${eventId}/assignments/${assignmentId}/submit`, {
    scores,
    privateNote: note,
  });
}

/** Ham metin cevabı (CSV gibi): TestClient cevabı JSON sanıp ayrıştırdığı için ayrı bir yardımcı. */
export async function rawGet(t: TestApp, client: TestClient, path: string) {
  const { port } = t.app.getHttpServer().address() as AddressInfo;
  const response = await fetch(`http://127.0.0.1:${port}${path}`, {
    headers: { cookie: client.cookie, 'x-forwarded-for': client.ip },
  });
  const bytes = Buffer.from(await response.arrayBuffer());
  // Response.text() baştaki UTF-8 işaretini (BOM) siler; testin görmesi gereken işaret bu yüzden elle çözülür.
  const text = new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes);
  return { status: response.status, headers: response.headers, bytes, text };
}
