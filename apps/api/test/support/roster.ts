import type { Category } from '@gamejam/shared';
import { eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import {
  applications,
  categoryQuotas,
  departments,
  eventRoles,
  eventSettings,
  faculties,
  files,
  participants,
} from '../../src/db/schema/index.js';
import type { TestApp } from './app.js';

/** 1×1 piksellik gerçek bir PNG. */
export const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

const units = new WeakMap<TestApp, Promise<{ facultyId: string; departmentId: string }>>();

/** Başvurunun zorunlu alanları için bir fakülte ve bölüm; her test uygulaması için bir kez açılır. */
function unitOf(t: TestApp) {
  let unit = units.get(t);
  if (!unit) {
    unit = (async () => {
      const [faculty] = await t.db
        .insert(faculties)
        .values({ name: `Fakülte ${randomUUID()}` })
        .returning();
      const [department] = await t.db
        .insert(departments)
        .values({ facultyId: faculty!.id, name: 'Bilgisayar Mühendisliği' })
        .returning();
      return { facultyId: faculty!.id, departmentId: department!.id };
    })();
    units.set(t, unit);
  }
  return unit;
}

export interface Person {
  userId: string;
  email: string;
  participantId: string;
  applicationId: string;
  category: Category;
  fullName: string;
}

/**
 * Onaylanmış, aktif bir katılımcı: hesap, onaylı başvuru, katılımcı kaydı ve etkinlik rolü.
 * Katılım onayının gerçek akışı kabul testlerinde denenir; burada yalnızca sonucu hazırlanır.
 */
export async function addParticipant(
  t: TestApp,
  eventId: string,
  category: Category,
  name?: string,
): Promise<Person> {
  const { facultyId, departmentId } = await unitOf(t);
  const user = await t.createUser();
  const fullName =
    name ?? `${category === 'programmer' ? 'Programcı' : 'Tasarımcı'} ${randomUUID().slice(0, 6)}`;
  const fileId = randomUUID();
  await t.db.insert(files).values({
    id: fileId,
    eventId,
    ownerId: user.id,
    purpose: 'transcript',
    area: 'private',
    status: 'clean',
    originalName: 'transkript.pdf',
    storageKey: randomUUID(),
    mimeType: 'application/pdf',
    sizeBytes: 100,
    sha256: '0'.repeat(64),
    receivedAt: new Date(),
  });
  const [application] = await t.db
    .insert(applications)
    .values({
      eventId,
      applicantId: user.id,
      status: 'confirmed',
      category,
      fullName,
      studentNo: `2026${randomUUID().slice(0, 8)}`,
      phone: '05550000000',
      email: user.email,
      facultyId,
      departmentId,
      classYear: 2,
      gpa: 3,
      transcriptFileId: fileId,
      consentVersion: 'v1',
      consentAt: new Date(),
      studentVerifiedAt: new Date(),
      verifiedFileId: fileId,
      submittedAt: new Date(),
    })
    .returning({ id: applications.id });
  const [participant] = await t.db
    .insert(participants)
    .values({
      eventId,
      userId: user.id,
      applicationId: application!.id,
      category,
      confirmedAt: new Date(),
    })
    .returning({ id: participants.id });
  await t.grant(user.id, eventId, 'participant');
  return {
    userId: user.id,
    email: user.email,
    participantId: participant!.id,
    applicationId: application!.id,
    category,
    fullName,
  };
}

/**
 * Takım kuralına göre hazırlanmış etkinlik ve organizatör. `programmers` ve `designers` aktif katılımcı sayısıdır.
 * Varsayılan kural 2 takım × (2 programcı + 1 tasarımcı).
 */
export async function seedRoster(
  t: TestApp,
  options: {
    programmers: number;
    designers: number;
    rules?: { teamCount: number; programmersPerTeam: number; designersPerTeam: number };
  },
) {
  const event = await t.createEvent({ status: 'published' });
  await t.db
    .update(eventSettings)
    .set(options.rules ?? { teamCount: 2, programmersPerTeam: 2, designersPerTeam: 1 })
    .where(eq(eventSettings.eventId, event.id));
  // Ayrılma ve iptal akışı kategori kontenjanını da günceller: kontenjan satırları olmadan o akış çalışmaz.
  await t.db.insert(categoryQuotas).values([
    { eventId: event.id, category: 'programmer', capacity: 100, waitlistCapacity: 0 },
    { eventId: event.id, category: 'designer', capacity: 100, waitlistCapacity: 0 },
  ]);
  const organizer = await t.createUser();
  await t.grant(organizer.id, event.id, 'organizer');
  const people: Person[] = [];
  for (let index = 0; index < options.programmers; index++) {
    people.push(await addParticipant(t, event.id, 'programmer', `Programcı ${index + 1}`));
  }
  for (let index = 0; index < options.designers; index++) {
    people.push(await addParticipant(t, event.id, 'designer', `Tasarımcı ${index + 1}`));
  }
  return { eventId: event.id, organizer, org: await t.signIn(organizer), people };
}

/** Katılımcıyı rolüyle birlikte gerçek akıştaki gibi kapatmak yerine yalnızca rol satırını geri verir (eski oturum denemesi). */
export const regrantParticipantRole = (t: TestApp, userId: string, eventId: string) =>
  t.db.insert(eventRoles).values({ userId, eventId, role: 'participant' });
