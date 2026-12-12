import { eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import {
  applications,
  departments,
  eventRoles,
  faculties,
  files,
  participants,
  users,
} from '../../src/db/schema/index.js';
import type { TestApp } from './app.js';

export const MINUTE = 60_000;
export const HOUR = 3_600_000;

/** Eğitim testlerinin ortak kurulumu: yayındaki etkinlik, organizatör ve istenen sayıda eğitmen / katılımcı. */
export class TrainingWorld {
  private departmentId?: string;
  private facultyId?: string;

  constructor(readonly t: TestApp) {}

  async event() {
    return this.t.createEvent({ status: 'published' });
  }

  /** Etkinlikte verilen rolde, giriş yapmış bir kişi. */
  async member(
    eventId: string,
    role: 'organizer' | 'instructor' | 'assistant' | 'jury',
    name = 'Test Kişisi',
  ) {
    const user = await this.t.createUser();
    await this.t.db.update(users).set({ name }).where(eq(users.id, user.id)); // Ad testlerde okunur olsun.
    await this.t.grant(user.id, eventId, role);
    return { ...user, client: await this.t.signIn(user) };
  }

  /** Etkinliğin aktif (ya da verilen durumda) katılımcısı: başvuru, dosya ve katılımcı kaydıyla. */
  async participant(
    eventId: string,
    options: { status?: 'active' | 'left' | 'cancelled'; name?: string } = {},
  ) {
    const { t } = this;
    if (!this.departmentId) {
      const [faculty] = await t.db
        .insert(faculties)
        .values({ name: `Fakülte ${randomUUID()}` })
        .returning();
      const [department] = await t.db
        .insert(departments)
        .values({ facultyId: faculty!.id, name: 'Bilgisayar Mühendisliği' })
        .returning();
      this.facultyId = faculty!.id;
      this.departmentId = department!.id;
    }
    const user = await t.createUser();
    await t.db
      .update(users)
      .set({ name: options.name ?? 'Katılımcı' })
      .where(eq(users.id, user.id));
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
        category: 'programmer',
        fullName: options.name ?? 'Katılımcı',
        studentNo: `2026${randomUUID().slice(0, 8)}`,
        phone: '05550000000',
        email: user.email,
        facultyId: this.facultyId,
        departmentId: this.departmentId,
        classYear: 2,
        gpa: 3,
        transcriptFileId: fileId,
        consentVersion: 'v1',
        consentAt: new Date(),
        studentVerifiedAt: new Date(),
        verifiedFileId: fileId,
        submittedAt: new Date(),
      })
      .returning();
    const status = options.status ?? 'active';
    const [row] = await t.db
      .insert(participants)
      .values({
        eventId,
        userId: user.id,
        applicationId: application!.id,
        category: 'programmer',
        status,
        confirmedAt: new Date(),
        endedAt: status === 'active' ? null : new Date(),
      })
      .returning();
    if (status === 'active')
      await t.db.insert(eventRoles).values({ eventId, userId: user.id, role: 'participant' });
    return { ...user, participantId: row!.id, client: await t.signIn(user) };
  }
}
