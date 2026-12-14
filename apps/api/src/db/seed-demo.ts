import { CONSENT, passwordSchema } from '@gamejam/shared';
import { and, eq, sql } from 'drizzle-orm';
import { createHash, randomUUID } from 'node:crypto';
import { hashPassword } from '../modules/auth/password.js';
import { createDb, createPool } from './client.js';
import {
  accounts,
  applications,
  applicationStatusHistory,
  categoryQuotas,
  departments,
  eventRoles,
  events,
  eventSettings,
  faculties,
  files,
  formVersions,
  invitations,
  participants,
  storageUsage,
  users,
} from './schema/index.js';

/**
 * Canlı gösterim için iki demo hesap. Bütün veriler uydurmadır; gerçek öğrenci verisi kullanılmaz.
 * Önce `seed` çalışmış olmalı: hesaplar onun açtığı örnek etkinliğe eklenir.
 * Var olan veriye dokunmaz: e-postası kayıtlı olan hesap atlanır, hiçbir kayıt değiştirilmez ya da silinmez.
 */
const EVENT_SLUG = 'ornek-game-jam';

const STUDENT = { email: 'ogrenci@ogr.ornek.test', name: 'Ada Öğrenci' } as const;
const PARTICIPANT = { email: 'katilimci@ogr.ornek.test', name: 'Kaan Katılımcı' } as const;

const { DATABASE_URL, SEED_PASSWORD } = process.env;
if (!DATABASE_URL) throw new Error('DATABASE_URL tanımlı değil');
const password = passwordSchema.safeParse(SEED_PASSWORD);
if (!password.success) throw new Error('SEED_PASSWORD en az 12 karakter olmalı (.env)');

const hours = (count: number) => new Date(Date.now() + count * 60 * 60 * 1000);
const pool = createPool(DATABASE_URL);
try {
  const passwordHash = await hashPassword(password.data);
  const added: string[] = [];
  await createDb(pool).transaction(async (tx) => {
    const [event] = await tx.select({ id: events.id }).from(events).where(eq(events.slug, EVENT_SLUG));
    if (!event) {
      throw new Error(`"${EVENT_SLUG}" etkinliği yok. Önce örnek veriyi ekle: pnpm db:seed`);
    }

    /** Hesabı parolasıyla açar; e-posta kayıtlıysa atlar ve null döner. */
    const createAccount = async (person: { email: string; name: string }) => {
      const [existing] = await tx.select({ id: users.id }).from(users).where(eq(users.email, person.email));
      if (existing) {
        console.log(`Atlandı (hesap zaten var): ${person.email}`);
        return null;
      }
      const [user] = await tx
        .insert(users)
        .values({ ...person, status: 'active', emailVerified: true })
        .returning({ id: users.id });
      if (!user) throw new Error('Kullanıcı eklenemedi');
      await tx
        .insert(accounts)
        .values({ userId: user.id, accountId: user.id, providerId: 'credential', password: passwordHash });
      added.push(person.email);
      return user.id;
    };

    // 1) Başvurmamış öğrenci: yalnızca hesap. Başvuru formunu açıp başvuru yapabilir.
    await createAccount(STUDENT);

    // 2) Daveti onaylamış katılımcı: başvuru, öğrenci doğrulaması, davet, katılımcı kaydı ve rol.
    const userId = await createAccount(PARTICIPANT);
    if (!userId) return;

    const [department] = await tx
      .select({ facultyId: departments.facultyId, id: departments.id })
      .from(departments)
      .innerJoin(faculties, eq(faculties.id, departments.facultyId))
      .where(
        and(eq(faculties.name, 'Mühendislik Fakültesi'), eq(departments.name, 'Bilgisayar Mühendisliği')),
      );
    if (!department)
      throw new Error('Mühendislik Fakültesi / Bilgisayar Mühendisliği yok. Önce: pnpm db:seed');
    const [form] = await tx
      .select({ id: formVersions.id })
      .from(formVersions)
      .where(and(eq(formVersions.eventId, event.id), eq(formVersions.isActive, true)));
    const [settings] = await tx
      .select({ invitationHours: eventSettings.invitationHours })
      .from(eventSettings)
      .where(eq(eventSettings.eventId, event.id));
    // Öğrenci durumunu organizatör doğrulamış gibi gösterilir; organizatör yoksa doğrulayan boş kalır.
    const [organizer] = await tx
      .select({ userId: eventRoles.userId })
      .from(eventRoles)
      .where(and(eq(eventRoles.eventId, event.id), eq(eventRoles.role, 'organizer')))
      .limit(1);
    const organizerId = organizer?.userId ?? null;

    // Zaman çizelgesi: başvuru gönderilir, doğrulanır, değerlendirilir, davet edilir, onaylanır (en son an: şimdi).
    const at = {
      uploaded: hours(-7),
      submitted: hours(-6),
      verified: hours(-5),
      inReview: hours(-4),
      selected: hours(-3),
      invited: hours(-2),
      confirmed: hours(0),
    };

    // Veritabanı, doğrulanan her başvurunun bir belgeye bağlı olmasını ister; belge kaydı uydurmadır, diskte dosya yoktur.
    const transcriptSize = 1024;
    const [transcript] = await tx
      .insert(files)
      .values({
        eventId: event.id,
        ownerId: userId,
        purpose: 'transcript',
        area: 'private',
        status: 'clean',
        originalName: 'demo-transkript.pdf',
        storageKey: randomUUID(),
        mimeType: 'application/pdf',
        sizeBytes: transcriptSize,
        sha256: createHash('sha256').update('demo-transkript').digest('hex'),
        receivedAt: at.uploaded,
        scannedAt: at.uploaded,
        scanDetail: 'Demo kaydı: dosya içeriği yok',
      })
      .returning({ id: files.id });
    if (!transcript) throw new Error('Dosya kaydı eklenemedi');
    await tx.insert(storageUsage).values({ eventId: event.id, userId, usedBytes: transcriptSize });

    const [application] = await tx
      .insert(applications)
      .values({
        eventId: event.id,
        applicantId: userId,
        status: 'confirmed',
        category: 'programmer',
        fullName: PARTICIPANT.name,
        studentNo: 'DEMO000001',
        phone: '05550000000',
        email: PARTICIPANT.email,
        facultyId: department.facultyId,
        departmentId: department.id,
        classYear: 3,
        gpa: 3.2,
        transcriptFileId: transcript.id,
        githubUsername: null,
        experience: 'Demo verisi: küçük bir platform oyunu denedi.',
        technologies: ['Godot', 'GDScript'],
        motivation: 'Demo verisi: takımla oyun yapmayı öğrenmek istiyorum.',
        formVersionId: form?.id ?? null,
        extraAnswers: { oyun_motoru: 'Godot' },
        consentVersion: CONSENT.version,
        consentAt: at.uploaded,
        studentVerifiedAt: at.verified,
        studentVerifiedBy: organizerId,
        verifiedFileId: transcript.id,
        submittedAt: at.submitted,
      })
      .returning({ id: applications.id });
    if (!application) throw new Error('Başvuru eklenemedi');

    // Durum geçmişi, başvuru durum makinesinin (shared/statuses.ts) izin verdiği yolu izler.
    const history = [
      ['draft', 'submitted', userId, at.submitted],
      ['submitted', 'verified', organizerId, at.verified],
      ['verified', 'in_review', organizerId, at.inReview],
      ['in_review', 'selected', organizerId, at.selected],
      ['selected', 'invited', organizerId, at.invited],
      ['invited', 'confirmed', userId, at.confirmed],
    ] as const;
    await tx.insert(applicationStatusHistory).values(
      history.map(([fromStatus, toStatus, actorId, createdAt]) => ({
        eventId: event.id,
        applicationId: application.id,
        fromStatus,
        toStatus,
        actorId,
        createdAt,
      })),
    );

    // Davet kabul edilmiş; yeri davet ayırmıştı, bu yüzden kategori kontenjanında bir yer dolu sayılır.
    const [seat] = await tx
      .update(categoryQuotas)
      .set({ occupied: sql`${categoryQuotas.occupied} + 1` })
      .where(
        and(
          eq(categoryQuotas.eventId, event.id),
          eq(categoryQuotas.category, 'programmer'),
          sql`${categoryQuotas.occupied} < ${categoryQuotas.capacity}`,
        ),
      )
      .returning({ occupied: categoryQuotas.occupied });
    if (!seat) throw new Error('Programcı kontenjanı dolu ya da tanımlı değil; demo katılımcı eklenemedi.');
    const sentAt = new Date(at.invited.getTime() + 60 * 1000);
    await tx.insert(invitations).values({
      eventId: event.id,
      applicationId: application.id,
      status: 'accepted',
      createdAt: at.invited,
      sentAt,
      expiresAt: new Date(sentAt.getTime() + (settings?.invitationHours ?? 72) * 60 * 60 * 1000),
      respondedAt: at.confirmed,
    });

    // Daveti onaylayınca olduğu gibi: katılımcı kaydı ve rol birlikte açılır (AdmissionService.accept).
    await tx.insert(participants).values({
      eventId: event.id,
      userId,
      applicationId: application.id,
      category: 'programmer',
      confirmedAt: at.confirmed,
    });
    await tx
      .insert(eventRoles)
      .values({ eventId: event.id, userId, role: 'participant' })
      .onConflictDoNothing();
  });
  console.log(
    added.length > 0
      ? `Demo hesaplar eklendi: ${added.join(', ')}`
      : 'Demo hesaplar zaten var, yeni hesap eklenmedi.',
  );
} finally {
  await pool.end();
}
