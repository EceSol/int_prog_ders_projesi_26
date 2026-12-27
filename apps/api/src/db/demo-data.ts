import {
  amountKurus,
  CONSENT,
  DEFAULT_THEME_TOKENS,
  type ApplicationStatus,
  type Category,
} from '@gamejam/shared';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { createHash, randomUUID } from 'node:crypto';
import PDFDocument from 'pdfkit';
import sharp from 'sharp';
import { lockEventForWrite } from '../modules/events/event-lock.js';
import { EventSiteService } from '../modules/events/event-site.service.js';
import type { FileStorage } from '../modules/files/file-storage.js';
import { extractEntry, listArchive } from '../modules/jam/game-archive.js';
import { mediaPhotoVariants } from '../modules/media/media-photo.js';
import { insertDefaultInputTypes } from '../modules/teams/creative-input-defaults.js';
import { rosterHash } from '../modules/teams/distribution.js';
import type { Db, Tx } from './client.js';
import { type DemoGame, demoGameZip } from './demo-games.js';
import {
  accounts,
  applications,
  applicationStatusHistory,
  attendanceRecords,
  attendanceSessions,
  awardCategories,
  awards,
  budgetCategories,
  budgetItems,
  categoryQuotas,
  criteria,
  criteriaSets,
  departments,
  devlogs,
  earnings,
  eventArchives,
  eventRoles,
  events,
  eventSettings,
  eventStages,
  faculties,
  files,
  formVersions,
  games,
  gameVersionFiles,
  gameVersions,
  invitations,
  inventoryResources,
  jams,
  juryEvaluations,
  juryScores,
  meals,
  mediaPhotos,
  mediaPosts,
  organizerTasks,
  participants,
  resourceAllocations,
  selectionEntries,
  selectionLists,
  sponsors,
  storageUsage,
  supportTickets,
  teamGenerations,
  teamMembers,
  teams,
  teamTasks,
  themeVersions,
  trainings,
  trainingStaff,
  users,
} from './schema/index.js';

const EVENT_SLUG = 'ornek-game-jam';
const HOUR = 60 * 60 * 1000;
const afterHours = (time: Date, count: number) => new Date(time.getTime() + count * HOUR);

interface SampleTeam {
  name: string;
  game: string;
  description: string;
  /** Yüklenmiş sürüm. Yoksa ekip henüz oyun göndermemiştir. */
  build?: { game: DemoGame; notes: string };
}

const SAMPLES = [
  {
    slug: 'ornek-jam-alacakaranlik',
    name: 'Alacakaranlık Game Jam',
    theme: 'Işık ve Gölge',
    description: 'Kısa döngülerle ışığın ve gölgenin oyun mekaniğine dönüştüğü bir yarışma.',
    teams: [
      { name: 'Kıvılcım', game: 'Son Fener', description: 'Sönen fenerleri yakarak eve giden yolu bul.' },
      {
        name: 'Gece Vardiyası',
        game: 'Gölge Hattı',
        description: 'Sokak lambalarının arasından sessizce ilerle.',
        build: {
          game: 'golge',
          notes: 'Dört sokak var, her sokakta lambalar biraz daha hızlı yanıp sönüyor.',
        },
      },
    ],
    names: ['Ada Kum', 'Bora Kıyı', 'Ceren Mercan', 'Doruk Yel'],
    archived: false,
  },
  {
    slug: 'ornek-jam-kiyi',
    name: 'Kıyı Game Jam',
    theme: 'Gelgit',
    description: 'Denizin değişen ritminden yola çıkan oyunlar. Geçen yılın yarışma sonuçları.',
    teams: [
      {
        name: 'Kıyı Haritası',
        game: 'Çekilen Sular',
        description: 'Gelgit çekilirken kıyıda ortaya çıkan kabukları topla.',
        build: {
          game: 'gelgit',
          notes: 'Su düzenli aralıklarla yükselip çekiliyor. Sekiz kabukta oyun bitiyor.',
        },
      },
      {
        name: 'Deniz Feneri',
        game: 'Sis Nöbeti',
        description: 'Sisin içinde teknelere ışıkla yol göster.',
        build: { game: 'sis', notes: 'Tekneler zamanla sıklaşıyor. Sekiz tekneyi kurtaran oyunu kazanıyor.' },
      },
    ],
    names: ['Ege Ilgın', 'Feriha Bulut', 'Güneş Doruk', 'Işıl Bora'],
    archived: true,
  },
] as const satisfies readonly { teams: readonly SampleTeam[]; [key: string]: unknown }[];

type Person = { email: string; name: string };
type Enrollment = { participantId: string; userId: string; category: Category };
type Unit = { facultyId: string; id: string };
type SampleOutcome = 'confirmed' | 'rejected' | 'waitlisted' | 'withdrawn';
type SampleApplication = { applicationId: string; category: Category; status: SampleOutcome };

const returningApplicant = { email: 'sedef-ayaz@ornek.test', name: 'Sedef Ayaz' };
type Sample = (typeof SAMPLES)[number];

/** Yalnızca örnek kişiye ait, gerçek bir PDF dosyası üretir. Dışarıdan belge almaz. */
async function demoTranscript(person: Person) {
  const pdf = new PDFDocument({ size: 'A4', margin: 48 });
  pdf.fontSize(20).text('Örnek öğrenci belgesi');
  pdf.moveDown().fontSize(12).text(person.name).text(person.email);
  pdf.moveDown().text('Gösterim verisidir. Gerçek öğrenci bilgisi içermez.');
  pdf.end();
  const chunks: Buffer[] = [];
  for await (const chunk of pdf) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks);
}

export async function insertDemoData(db: Db, storage: FileStorage, passwordHash: string, now = new Date()) {
  const written: string[] = [];
  const added: string[] = [];
  try {
    await db.transaction(async (tx) => {
      // Birden çok çalıştırma ortak örnek etkinlik üzerinden sıraya girer.
      const [first] = await tx
        .select({ id: events.id })
        .from(events)
        .where(eq(events.slug, EVENT_SLUG))
        .for('update');
      if (!first) throw new Error('Önce pnpm db:seed ile örnek etkinliği oluştur.');
      const [department] = await tx
        .select({ facultyId: departments.facultyId, id: departments.id })
        .from(departments)
        .innerJoin(faculties, eq(faculties.id, departments.facultyId))
        .where(
          and(eq(faculties.name, 'Mühendislik Fakültesi'), eq(departments.name, 'Bilgisayar Mühendisliği')),
        );
      if (!department) throw new Error('Örnek bölüm bulunamadı. Önce pnpm db:seed çalıştır.');
      const staff = await tx
        .select({ id: users.id, email: users.email })
        .from(users)
        .where(inArray(users.email, ['organizator@ornek.test', 'egitmen@ornek.test', 'juri@ornek.test']));
      const organizerId = staff.find((user) => user.email === 'organizator@ornek.test')?.id;
      const instructorId = staff.find((user) => user.email === 'egitmen@ornek.test')?.id;
      const jurorId = staff.find((user) => user.email === 'juri@ornek.test')?.id;
      if (!organizerId || !instructorId || !jurorId)
        throw new Error('Örnek organizatör, eğitmen ve jüri hesapları bulunamadı.');

      async function store(content: Buffer) {
        const key = randomUUID();
        written.push(key); // Yazma yarıda kalsa da temizlensin.
        await storage.write(key, content);
        return key;
      }

      async function createAccount(person: Person) {
        const [user] = await tx
          .insert(users)
          .values({ ...person, status: 'active', emailVerified: true })
          .onConflictDoNothing({ target: users.email })
          .returning({ id: users.id });
        if (!user) return;
        await tx
          .insert(accounts)
          .values({ userId: user.id, accountId: user.id, providerId: 'credential', password: passwordHash });
        return user.id;
      }

      async function createApplication(
        eventId: string,
        person: Person,
        userId: string,
        category: Category,
        at: Date,
        unit: Unit,
        classYear: number,
        status: SampleOutcome,
        formVersionId: string | null,
        submissionOffset: number,
      ): Promise<SampleApplication> {
        const receivedAt = afterHours(at, submissionOffset - 1);
        const submittedAt = afterHours(at, submissionOffset);
        const verifiedAt = afterHours(submittedAt, 1);
        const pdf = await demoTranscript(person);
        const storageKey = await store(pdf);
        const [file] = await tx
          .insert(files)
          .values({
            eventId,
            ownerId: userId,
            purpose: 'transcript',
            area: 'private',
            status: 'clean',
            originalName: 'ornek-ogrenci-belgesi.pdf',
            mimeType: 'application/pdf',
            storageKey,
            sizeBytes: pdf.length,
            sha256: createHash('sha256').update(pdf).digest('hex'),
            receivedAt,
            scanDetail: 'Güvenilir örnek veri: uygulamanın ürettiği sentetik belge',
          })
          .returning({ id: files.id });
        await tx.insert(storageUsage).values({ eventId, userId, usedBytes: pdf.length });
        const [application] = await tx
          .insert(applications)
          .values({
            eventId,
            applicantId: userId,
            status,
            category,
            fullName: person.name,
            studentNo:
              'ORNEK' +
              person.email
                .split('@')[0]!
                .replace(/[^a-zA-Z0-9]/g, '')
                .slice(-12)
                .toUpperCase(),
            phone: '05550000000',
            email: person.email,
            facultyId: unit.facultyId,
            departmentId: unit.id,
            classYear,
            gpa: 3.2,
            transcriptFileId: file!.id,
            verifiedFileId: status === 'withdrawn' ? null : file!.id,
            experience: 'Küçük oyun prototipleri hazırladım.',
            technologies: ['Godot'],
            motivation: 'Takım çalışmasıyla yeni oyunlar geliştirmek istiyorum.',
            formVersionId,
            consentVersion: CONSENT.version,
            consentAt: receivedAt,
            studentVerifiedAt: status === 'withdrawn' ? null : verifiedAt,
            studentVerifiedBy: status === 'withdrawn' ? null : organizerId,
            submittedAt,
            createdAt: receivedAt,
            updatedAt: at,
          })
          .returning({ id: applications.id });

        const history: [ApplicationStatus, ApplicationStatus, string | undefined, Date][] = [
          ['draft', 'submitted', userId, submittedAt],
        ];
        if (status === 'withdrawn') {
          history.push(['submitted', 'withdrawn', userId, afterHours(submittedAt, 1)]);
        } else {
          history.push(
            ['submitted', 'verified', organizerId, verifiedAt],
            ['verified', 'in_review', organizerId, afterHours(verifiedAt, 1)],
            ['in_review', status === 'confirmed' ? 'selected' : status, organizerId, afterHours(at, -3)],
          );
        }
        if (status === 'confirmed') {
          history.push(
            ['selected', 'invited', organizerId, afterHours(at, -2)],
            ['invited', 'confirmed', userId, at],
          );
        }
        const applicationId = application!.id;
        await tx.insert(applicationStatusHistory).values(
          history.map(([fromStatus, toStatus, actorId, createdAt]) => ({
            eventId,
            applicationId,
            fromStatus,
            toStatus,
            actorId,
            createdAt,
          })),
        );
        return { applicationId, category, status };
      }

      async function enroll(
        eventId: string,
        person: Person,
        category: Category,
        at: Date,
        formVersionId: string | null,
        submissionOffset = -6,
      ) {
        const userId = await createAccount(person);
        if (!userId) return;
        if (!department) throw new Error('Örnek bölüm bulunamadı.');
        const application = await createApplication(
          eventId,
          person,
          userId,
          category,
          at,
          department,
          3,
          'confirmed',
          formVersionId,
          submissionOffset,
        );
        const { applicationId } = application;
        const [seat] = await tx
          .update(categoryQuotas)
          .set({ occupied: sql`${categoryQuotas.occupied} + 1` })
          .where(
            and(
              eq(categoryQuotas.eventId, eventId),
              eq(categoryQuotas.category, category),
              sql`${categoryQuotas.occupied} < ${categoryQuotas.capacity}`,
            ),
          )
          .returning({ occupied: categoryQuotas.occupied });
        if (!seat) throw new Error('Örnek katılımcı için boş kontenjan bulunamadı.');
        await tx.insert(invitations).values({
          eventId,
          applicationId,
          status: 'accepted',
          sentAt: afterHours(at, -2),
          expiresAt: afterHours(at, 70),
          respondedAt: at,
          createdAt: afterHours(at, -2),
        });
        const [participant] = await tx
          .insert(participants)
          .values({ eventId, userId, applicationId, category, confirmedAt: at })
          .returning({ id: participants.id });
        await tx.insert(eventRoles).values({ eventId, userId, role: 'participant' });
        return { participantId: participant!.id, userId, ...application } satisfies Enrollment &
          SampleApplication;
      }

      const [form] = await tx
        .select({ id: formVersions.id })
        .from(formVersions)
        .where(and(eq(formVersions.eventId, first.id), eq(formVersions.isActive, true)));
      const student = { email: 'ogrenci@ogr.ornek.test', name: 'Ada Öğrenci' };
      if (await createAccount(student)) added.push(student.email);
      const participant = { email: 'katilimci@ogr.ornek.test', name: 'Kaan Katılımcı' };
      if (await enroll(first.id, participant, 'programmer', now, form?.id ?? null))
        added.push(participant.email);

      for (const sample of SAMPLES) {
        const year = now.getFullYear() - Number(sample.archived);
        const start = sample.archived ? new Date(Date.UTC(year, 6, 12, 9)) : afterHours(now, -12);
        const [event] = await tx
          .insert(events)
          .values({
            slug: sample.slug,
            name: sample.name,
            description: sample.description,
            location: 'Balıkesir',
            year,
            status: 'published',
            createdBy: organizerId,
            publishedAt: afterHours(start, -336),
            createdAt: afterHours(start, -336),
            updatedAt: afterHours(start, -336),
          })
          .onConflictDoNothing({ target: events.slug })
          .returning({ id: events.id });
        if (!event) continue;
        const eventId = event.id;
        await lockEventForWrite(tx, eventId);
        const enrollmentAt = afterHours(start, -120);
        const resultsAt = afterHours(enrollmentAt, -3);
        await tx.insert(eventSettings).values({
          eventId,
          teamCount: 2,
          programmersPerTeam: 1,
          designersPerTeam: 1,
          selectionResultsAt: resultsAt,
          juryResultsAt: sample.archived ? afterHours(start, 72) : null,
        });
        await tx.insert(categoryQuotas).values([
          { eventId, category: 'programmer', capacity: 2, waitlistCapacity: sample.archived ? 0 : 1 },
          { eventId, category: 'designer', capacity: 2, waitlistCapacity: sample.archived ? 1 : 0 },
        ]);
        const [organizerRole] = await tx
          .insert(eventRoles)
          .values([
            { eventId, userId: organizerId, role: 'organizer' },
            { eventId, userId: instructorId, role: 'instructor' },
            { eventId, userId: jurorId, role: 'jury' },
          ])
          .returning({ id: eventRoles.id });
        await insertDefaultInputTypes(tx, eventId);
        await tx.insert(eventStages).values([
          {
            eventId,
            stage: 'application',
            startsAt: afterHours(start, -336),
            endsAt: afterHours(start, -168),
          },
          { eventId, stage: 'training', startsAt: afterHours(start, -72), endsAt: afterHours(start, -12) },
          { eventId, stage: 'jam', startsAt: start, endsAt: afterHours(start, 48) },
          { eventId, stage: 'results', startsAt: afterHours(start, 72), endsAt: afterHours(start, 96) },
        ]);
        await tx.insert(jams).values({
          eventId,
          startsAt: start,
          revealAt: start,
          submissionDeadline: afterHours(start, 48),
          themeTitle: sample.theme,
          themeDescription: sample.description,
        });
        const roster: Enrollment[] = [];
        const sampleApplications: SampleApplication[] = [];
        for (const [index, name] of sample.names.entries()) {
          const person = { email: sample.slug + '-' + (index + 1) + '@ornek.test', name };
          const row = await enroll(
            eventId,
            person,
            index % 2 === 0 ? 'programmer' : 'designer',
            enrollmentAt,
            null,
            -54,
          );
          if (!row) throw new Error('Örnek etkinliğin kişi adresi zaten kullanılıyor: ' + person.email);
          roster.push(row);
          sampleApplications.push(row);
        }
        const cases = [
          {
            person: returningApplicant,
            unit: 'Matematik',
            category: 'programmer',
            classYear: 2,
            status: sample.archived ? 'rejected' : 'waitlisted',
          },
          {
            person: sample.archived
              ? { email: 'ilgaz-yosun@ornek.test', name: 'Ilgaz Yosun' }
              : { email: 'defne-yamac@ornek.test', name: 'Defne Yamaç' },
            unit: 'Grafik Tasarımı',
            category: 'designer',
            classYear: 4,
            status: sample.archived ? 'waitlisted' : 'rejected',
          },
          {
            person: sample.archived
              ? { email: 'arya-cise@ornek.test', name: 'Arya Çise' }
              : { email: 'baran-esinti@ornek.test', name: 'Baran Esinti' },
            unit: 'İşletme',
            category: 'designer',
            classYear: 1,
            status: 'withdrawn',
          },
        ] as const;
        const units = await tx
          .select({ id: departments.id, facultyId: departments.facultyId, name: departments.name })
          .from(departments)
          .where(
            inArray(
              departments.name,
              cases.map(({ unit }) => unit),
            ),
          );
        for (const entry of cases) {
          const unit = units.find(({ name }) => name === entry.unit);
          if (!unit) throw new Error('Örnek bölüm bulunamadı: ' + entry.unit);
          const createdId = await createAccount(entry.person);
          const [existing] =
            !createdId && entry.person === returningApplicant
              ? await tx.select({ id: users.id }).from(users).where(eq(users.email, entry.person.email))
              : [];
          const userId = createdId ?? existing?.id;
          if (!userId)
            throw new Error('Örnek etkinliğin kişi adresi zaten kullanılıyor: ' + entry.person.email);
          sampleApplications.push(
            await createApplication(
              eventId,
              entry.person,
              userId,
              entry.category,
              enrollmentAt,
              unit,
              entry.classYear,
              entry.status,
              null,
              -54,
            ),
          );
        }
        await createSelection(tx, eventId, organizerId, sampleApplications, resultsAt);
        const gameIds = await createTeamsAndGames(tx, store, sample, eventId, organizerId, roster, start);
        await createTraining(tx, eventId, organizerId, instructorId, roster, start, sample.archived);
        await createMedia(tx, store, eventId, organizerId, afterHours(start, 8), sample.archived);
        if (sample.archived) {
          await createJury(tx, eventId, organizerId, jurorId, start);
          const archivedAt = afterHours(start, 96);
          await tx
            .update(events)
            .set({ status: 'archived', archivedAt, updatedAt: archivedAt })
            .where(eq(events.id, eventId));
          await createArchive(tx, db, eventId, organizerId, gameIds, archivedAt);
        } else {
          await createResources(tx, eventId, organizerRole!.id, start, roster.length);
        }
        added.push(sample.slug);
      }
    });
    return added;
  } catch (error) {
    for (const key of written) await storage.remove(key);
    throw error;
  }
}

async function createTraining(
  tx: Tx,
  eventId: string,
  organizerId: string,
  instructorId: string,
  roster: Enrollment[],
  start: Date,
  archived: boolean,
) {
  const topics = [
    'Oyun döngüsü ve prototip',
    archived ? 'Ses, ritim ve geri bildirim' : 'Işık, renk ve sahne tasarımı',
  ];
  for (const [index, title] of topics.entries()) {
    const startsAt = afterHours(start, -48 + index * 24);
    const endsAt = afterHours(startsAt, 2);
    const [training] = await tx
      .insert(trainings)
      .values({
        eventId,
        title,
        location: 'Oyun atölyesi',
        startsAt,
        endsAt,
        status: 'completed',
        createdAt: afterHours(startsAt, -24),
        updatedAt: endsAt,
      })
      .returning({ id: trainings.id });
    const trainingId = training!.id;
    const [staff] = await tx
      .insert(trainingStaff)
      .values({ eventId, trainingId, userId: instructorId, role: 'instructor' })
      .returning({ id: trainingStaff.id });
    if (archived) {
      const hourlyRateKurus = 40_000;
      const minutes = 120;
      await tx.insert(earnings).values({
        eventId,
        trainingStaffId: staff!.id,
        userId: instructorId,
        plannedMinutes: minutes,
        actualMinutes: minutes,
        approvedMinutes: minutes,
        hourlyRateKurus,
        amountKurus: amountKurus(minutes, hourlyRateKurus),
        status: 'paid',
        approvedBy: organizerId,
        approvedAt: endsAt,
        paidAt: afterHours(endsAt, 1),
        paymentNote: 'Atölye ücreti ödendi',
        createdAt: endsAt,
        updatedAt: afterHours(endsAt, 1),
      });
    }
    const [session] = await tx
      .insert(attendanceSessions)
      .values({ eventId, trainingId, title, startsAt, endsAt, createdAt: startsAt })
      .returning({ id: attendanceSessions.id });
    await tx.insert(attendanceRecords).values(
      roster.map(({ participantId }, seat): typeof attendanceRecords.$inferInsert => ({
        eventId,
        participantId,
        sessionId: session!.id,
        status: seat === index ? 'late' : 'present',
        method: 'manual',
        recordedBy: organizerId,
        recordedAt: endsAt,
        note: 'Atölye yoklama listesi',
      })),
    );
  }
}

async function createSelection(
  tx: Tx,
  eventId: string,
  organizerId: string,
  rows: SampleApplication[],
  at: Date,
) {
  const [set] = await tx
    .insert(criteriaSets)
    .values({
      eventId,
      kind: 'selection',
      version: 1,
      status: 'active',
      createdBy: organizerId,
      createdAt: afterHours(at, -24),
    })
    .returning({ id: criteriaSets.id });
  await tx.insert(criteria).values({ eventId, setId: set!.id, name: 'Atölye deneyimi', weight: 100 });
  const [list] = await tx
    .insert(selectionLists)
    .values({
      eventId,
      criteriaSetId: set!.id,
      version: 1,
      status: 'final',
      createdBy: organizerId,
      finalizedBy: organizerId,
      createdAt: afterHours(at, -1),
      finalizedAt: at,
      publishedAt: at,
    })
    .returning({ id: selectionLists.id });
  const ranks = { programmer: 0, designer: 0 };
  await tx.insert(selectionEntries).values(
    rows.flatMap(({ applicationId, category, status }) => {
      if (status === 'withdrawn') return [];
      const rank = ++ranks[category];
      const score = status === 'rejected' ? 45 : 95 - rank * 5;
      return [
        {
          eventId,
          listId: list!.id,
          applicationId,
          category,
          outcome: status === 'confirmed' ? ('selected' as const) : status,
          rank,
          score,
          breakdown: {},
          isManual: true,
          manualReason: 'Örnek seçim listesi',
        },
      ];
    }),
  );
}

async function createJury(tx: Tx, eventId: string, organizerId: string, jurorId: string, start: Date) {
  const submittedAt = afterHours(start, 60);
  const [set] = await tx
    .insert(criteriaSets)
    .values({
      eventId,
      kind: 'jury',
      version: 1,
      status: 'active',
      createdBy: organizerId,
      createdAt: afterHours(start, 36),
      lockedAt: submittedAt,
    })
    .returning({ id: criteriaSets.id });
  const topics = await tx
    .insert(criteria)
    .values([
      { eventId, setId: set!.id, name: 'Oynanış', weight: 60, position: 0 },
      { eventId, setId: set!.id, name: 'Tema uyumu', weight: 40, position: 1 },
    ])
    .returning({ id: criteria.id, position: criteria.position });
  const versions = await tx
    .select({ id: gameVersions.id })
    .from(gameVersions)
    .where(and(eq(gameVersions.eventId, eventId), eq(gameVersions.isFinal, true)));
  for (const [index, version] of versions.entries()) {
    const [evaluation] = await tx
      .insert(juryEvaluations)
      .values({
        eventId,
        gameVersionId: version.id,
        jurorId,
        criteriaSetId: set!.id,
        status: 'submitted',
        feedback: 'Oyun döngüsü anlaşılır ve tema oynanışa yansıyor.',
        submittedAt,
        createdAt: submittedAt,
        updatedAt: submittedAt,
      })
      .returning({ id: juryEvaluations.id });
    await tx.insert(juryScores).values(
      topics.map((topic) => ({
        eventId,
        evaluationId: evaluation!.id,
        criterionId: topic.id,
        score: 8 + Number(index === topic.position),
      })),
    );
  }
}

async function createResources(
  tx: Tx,
  eventId: string,
  organizerRoleId: string,
  start: Date,
  headcount: number,
) {
  const [venue, catering, registration] = await tx
    .insert(budgetCategories)
    .values([
      { eventId, name: 'Mekân' },
      { eventId, name: 'İkram' },
      { eventId, name: 'Kayıt' },
    ])
    .returning({ id: budgetCategories.id });
  const date = start.toISOString().slice(0, 10);
  await tx.insert(budgetItems).values([
    {
      eventId,
      categoryId: venue!.id,
      kind: 'expense',
      description: 'Atölye salonu',
      plannedKurus: 250_000,
      actualKurus: 230_000,
      date,
    },
    {
      eventId,
      categoryId: catering!.id,
      kind: 'expense',
      description: 'Öğle ikramı',
      plannedKurus: 60_000,
      actualKurus: 54_000,
      date,
    },
    {
      eventId,
      categoryId: registration!.id,
      kind: 'income',
      description: 'Atölye biletleri',
      plannedKurus: 120_000,
      actualKurus: 100_000,
      date,
    },
  ]);
  await tx
    .insert(sponsors)
    .values({ eventId, name: 'Günbatımı Atölyesi', supportKind: 'cash', amountKurus: 240_000 });
  const [equipment] = await tx
    .insert(inventoryResources)
    .values([
      { eventId, name: 'Çizim tableti', kind: 'equipment', quantity: 4 },
      { eventId, name: 'Atölye bilgisayarı', kind: 'computer', quantity: 6 },
      { eventId, name: 'Ortak çalışma masası', kind: 'workspace', quantity: 2 },
    ])
    .returning({ id: inventoryResources.id });
  const [team] = await tx
    .select({ id: teams.id })
    .from(teams)
    .where(and(eq(teams.eventId, eventId), eq(teams.number, 1)));
  await tx.insert(resourceAllocations).values({
    eventId,
    resourceId: equipment!.id,
    teamId: team!.id,
    quantity: 1,
    note: 'Çizim masasında teslim edildi.',
  });
  await tx.insert(meals).values([
    {
      eventId,
      name: 'Öğle yemeği',
      startsAt: afterHours(start, 26),
      headcount,
      menu: 'Mercimek çorbası ve sebzeli pilav',
    },
    {
      eventId,
      name: 'Ara ikram',
      startsAt: afterHours(start, 30),
      headcount,
      menu: 'Meyve, kurabiye ve çay',
    },
  ]);
  await tx.insert(organizerTasks).values([
    {
      eventId,
      title: 'Sunum sırasını doğrula',
      description: 'Takımlarla salon saatlerini paylaş.',
      assigneeRoleId: organizerRoleId,
      dueAt: afterHours(start, 36),
      status: 'doing',
    },
    { eventId, title: 'Projeksiyon bağlantısını dene', dueAt: afterHours(start, 4), status: 'todo' },
    {
      eventId,
      title: 'Atölye masalarını kur',
      assigneeRoleId: organizerRoleId,
      dueAt: start,
      status: 'done',
    },
  ]);
}

type Store = (content: Buffer) => Promise<string>;

async function createMedia(
  tx: Tx,
  store: Store,
  eventId: string,
  authorId: string,
  time: Date,
  archived: boolean,
) {
  const descriptions = archived
    ? ['Kıyı atölyesinden renk çalışmaları.', 'Oyun sunumlarından önce hazırlanan son sahne.']
    : ['Alacakaranlık atölyesinde ilk sahne denemesi.'];
  let index = 0;
  for (const description of descriptions) {
    const [post] = await tx
      .insert(mediaPosts)
      .values({
        eventId,
        authorId,
        description,
        album: archived ? 'Kıyı atölyesi' : 'Yarışma hazırlığı',
        visibility: archived ? 'public' : 'event',
        createdAt: time,
        approvedAt: archived ? time : null,
      })
      .returning({ id: mediaPosts.id });
    const photoCount = archived && index === 0 ? 2 : 1;
    for (let position = 0; position < photoCount; position++) {
      const hue = (index++ * 82 + (archived ? 170 : 285)) % 360;
      const graphic = Buffer.from(
        `<svg width="960" height="600" xmlns="http://www.w3.org/2000/svg">` +
          `<rect width="960" height="600" fill="hsl(${hue},45%,24%)"/>` +
          `<circle cx="700" cy="180" r="110" fill="hsl(${(hue + 145) % 360},72%,66%)"/>` +
          `<path d="M0 570L355 245 570 510 740 325 960 535V600H0Z" fill="hsl(${hue},49%,48%)"/>` +
          '</svg>',
      );
      const input = await sharp(graphic).png().toBuffer();
      const { small, medium } = await mediaPhotoVariants(input);
      const [file] = await tx
        .insert(files)
        .values({
          eventId,
          ownerId: authorId,
          purpose: 'media_photo',
          area: 'private',
          status: 'clean',
          originalName: 'renk-calismasi.png',
          mimeType: 'image/png',
          storageKey: randomUUID(),
          sizeBytes: input.length,
          sha256: createHash('sha256').update(input).digest('hex'),
          receivedAt: time,
          scannedAt: time,
          createdAt: time,
        })
        .returning({ id: files.id });
      await tx.insert(mediaPhotos).values({
        eventId,
        postId: post!.id,
        fileId: file!.id,
        position,
        smallKey: await store(small.data),
        mediumKey: await store(medium.data),
        smallWidth: small.info.width,
        smallHeight: small.info.height,
        width: medium.info.width,
        height: medium.info.height,
      });
      await tx
        .insert(storageUsage)
        .values({ eventId, userId: authorId, usedBytes: input.length })
        .onConflictDoUpdate({
          target: [storageUsage.eventId, storageUsage.userId],
          set: { usedBytes: sql`${storageUsage.usedBytes} + ${input.length}` },
        });
    }
  }
}

/** Zip'i kaydeder ve yüklenen oyunlarla aynı denetim ve açma kodundan geçirip oynanabilir sürüme çevirir. */
async function createBuild(
  tx: Tx,
  store: Store,
  { game, notes }: NonNullable<SampleTeam['build']>,
  title: string,
  version: Pick<
    typeof gameVersions.$inferInsert,
    'eventId' | 'gameId' | 'isPublished' | 'submittedBy' | 'submittedAt'
  >,
) {
  const { eventId, submittedBy, submittedAt } = version;
  const zip = demoGameZip(game, title);
  const [file] = await tx
    .insert(files)
    .values({
      eventId,
      ownerId: submittedBy,
      purpose: 'game_build',
      area: 'games',
      status: 'clean',
      originalName: game + '.zip',
      mimeType: 'application/zip',
      storageKey: await store(zip),
      sizeBytes: zip.length,
      sha256: createHash('sha256').update(zip).digest('hex'),
      receivedAt: submittedAt,
      scanDetail: 'Güvenilir örnek veri: uygulamanın ürettiği oyun paketi',
    })
    .returning({ id: files.id });
  await tx
    .update(storageUsage)
    .set({ usedBytes: sql`${storageUsage.usedBytes} + ${zip.length}` })
    .where(and(eq(storageUsage.eventId, eventId), eq(storageUsage.userId, submittedBy)));
  const [row] = await tx
    .insert(gameVersions)
    .values({
      ...version,
      version: 1,
      buildFileId: file!.id,
      status: 'ready',
      isFinal: true,
      isPlayableInBrowser: true,
      notes,
    })
    .returning({ id: gameVersions.id });
  for (const entry of listArchive(zip).entries) {
    const data = await extractEntry(zip, entry);
    await tx.insert(gameVersionFiles).values({
      eventId,
      versionId: row!.id,
      path: entry.path,
      storageKey: await store(data),
      sizeBytes: data.length,
    });
  }
}

async function createTeamsAndGames(
  tx: Tx,
  store: Store,
  sample: Sample,
  eventId: string,
  organizerId: string,
  roster: Enrollment[],
  start: Date,
) {
  const grouped = [roster.slice(0, 2), roster.slice(2)];
  const [generation] = await tx
    .insert(teamGenerations)
    .values({
      eventId,
      version: 1,
      status: 'approved',
      seed: sample.slug,
      rules: { teamCount: 2, programmersPerTeam: 1, designersPerTeam: 1 },
      rosterHash: rosterHash(roster),
      preview: grouped.map((members, i) => ({
        number: i + 1,
        participantIds: members.map((item) => item.participantId),
      })),
      createdBy: organizerId,
      approvedBy: organizerId,
      approvedAt: afterHours(start, -12),
    })
    .returning({ id: teamGenerations.id });
  const gameIds: string[] = [];
  for (const [index, item] of (sample.teams as readonly SampleTeam[]).entries()) {
    const [team] = await tx
      .insert(teams)
      .values({
        eventId,
        generationId: generation!.id,
        number: index + 1,
        name: item.name,
      })
      .returning({ id: teams.id });
    const members = grouped[index]!;
    const memberRows = await tx
      .insert(teamMembers)
      .values(
        members.map(({ category, participantId }) => ({
          eventId,
          teamId: team!.id,
          category,
          participantId,
          joinedAt: afterHours(start, -12),
          duty: category === 'programmer' ? 'Programlama' : 'Oyun tasarımı',
        })),
      )
      .returning({ id: teamMembers.id, participantId: teamMembers.participantId });
    if (!sample.archived && index === 1) {
      const [author, teammate] = members;
      const scope = { eventId, teamId: team!.id };
      const assignment = memberRows.find((member) => member.participantId === teammate!.participantId);
      await tx.insert(teamTasks).values([
        { ...scope, createdBy: author!.userId, title: 'Son sokağı çiz' },
        {
          ...scope,
          createdBy: author!.userId,
          title: 'Lamba seslerini ekle',
          status: 'doing',
          assigneeId: assignment?.id,
        },
        { ...scope, createdBy: teammate!.userId, title: 'İlk sokakta gölge geçişini dene', status: 'done' },
      ]);
      await tx.insert(devlogs).values([
        {
          ...scope,
          authorId: author!.userId,
          title: 'İlk sokak hazır',
          body: 'Oyuncu lambaların arasından geçebiliyor.',
          createdAt: afterHours(start, 2),
        },
        {
          ...scope,
          authorId: teammate!.userId,
          title: 'Dört sokak birleştirildi',
          body: 'Sokaklar arası geçişi denedik. Son sokağın görselleri sırada.',
          createdAt: afterHours(start, 5),
        },
      ]);
      await tx.insert(supportTickets).values([
        {
          ...scope,
          createdBy: author!.userId,
          subject: 'Ses düzeyi denemesi',
          body: 'Sunum salonunda sesimizi deneyebilir miyiz?',
          createdAt: afterHours(start, 5),
        },
        {
          ...scope,
          createdBy: teammate!.userId,
          subject: 'Tarayıcıda tam ekran',
          body: 'Oyunu tarayıcıda tam ekran açabilir miyiz?',
          status: 'resolved',
          assigneeId: organizerId,
          resolution: 'Oyun sayfasındaki Tam ekran düğmesini kullanabilirsin.',
          createdAt: afterHours(start, 3),
          resolvedAt: afterHours(start, 4),
        },
      ]);
    }
    const [game] = await tx
      .insert(games)
      .values({
        eventId,
        teamId: team!.id,
        slug: sample.slug + '-oyun-' + (index + 1),
        title: item.game,
        description: item.description,
        engine: 'HTML5',
        status: sample.archived ? 'published' : 'draft',
        publishedAt: sample.archived ? afterHours(start, 72) : null,
        publishedBy: sample.archived ? organizerId : null,
      })
      .returning({ id: games.id });
    gameIds.push(game!.id);
    if (item.build) {
      await createBuild(tx, store, item.build, item.game, {
        eventId,
        gameId: game!.id,
        isPublished: sample.archived,
        submittedBy: members[0]!.userId,
        submittedAt: afterHours(start, sample.archived ? 36 : 6),
      });
    }
  }
  return gameIds;
}

async function createArchive(
  tx: Tx,
  db: Db,
  eventId: string,
  organizerId: string,
  gameIds: string[],
  archivedAt: Date,
) {
  const [theme] = await tx
    .insert(themeVersions)
    .values({
      eventId,
      version: 1,
      createdBy: organizerId,
      createdAt: afterHours(archivedAt, -168),
      tokens: {
        ...DEFAULT_THEME_TOKENS,
        primary: '#52CBB6',
        accent: '#E9A34E',
        background: '#132B37',
        layout: 'poster',
      },
    })
    .returning({ id: themeVersions.id });
  await tx
    .update(eventSettings)
    .set({ activeThemeVersionId: theme!.id })
    .where(eq(eventSettings.eventId, eventId));
  await tx
    .insert(sponsors)
    .values({ eventId, name: 'Kıyı Atölyeleri', tier: 'Mekân desteği', supportKind: 'in_kind' });
  const categories = await tx
    .insert(awardCategories)
    .values([
      { eventId, name: 'En iyi oyun', kind: 'jury', position: 0 },
      { eventId, name: 'En iyi tema yorumu', kind: 'jury', position: 1 },
    ])
    .returning({ id: awardCategories.id, position: awardCategories.position });
  await tx.insert(awards).values(
    categories.map(({ id, position }) => ({
      eventId,
      categoryId: id,
      gameId: gameIds[position]!,
      rank: 1,
      createdBy: organizerId,
      createdAt: afterHours(archivedAt, -24),
    })),
  );
  const snapshot = await new EventSiteService(db).buildArchiveSnapshot(tx, eventId);
  await tx
    .insert(eventArchives)
    .values({ eventId, version: 1, snapshot, createdBy: organizerId, createdAt: archivedAt });
}
