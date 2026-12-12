import { eq, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import {
  applications,
  jams,
  participants,
  teamGenerations,
  teamMembers,
  teams,
} from '../../src/db/schema/index.js';
import type { TestApp, TestClient } from './app.js';

export type JamTiming = 'upcoming' | 'open' | 'closed';

/**
 * Jam takvimi doğrudan veritabanına yazılır, saatler veritabanının kendi saatinden verilir.
 * open: başladı, son tarih yarın · closed: başladı, son tarih bir saat önce · upcoming: yarın başlar.
 */
export async function setJam(t: TestApp, eventId: string, timing: JamTiming) {
  const range = {
    open: {
      revealAt: sql`now() - interval '3 days'`,
      startsAt: sql`now() - interval '2 days'`,
      submissionDeadline: sql`now() + interval '1 day'`,
    },
    closed: {
      revealAt: sql`now() - interval '3 days'`,
      startsAt: sql`now() - interval '2 days'`,
      submissionDeadline: sql`now() - interval '1 hour'`,
    },
    upcoming: {
      revealAt: sql`now() + interval '1 day'`,
      startsAt: sql`now() + interval '2 days'`,
      submissionDeadline: sql`now() + interval '5 days'`,
    },
  }[timing];
  await t.db
    .insert(jams)
    .values({ eventId, themeTitle: 'Gizli tema', ...range })
    .onConflictDoUpdate({ target: jams.eventId, set: range });
}

/** Son tarihi veritabanı saatine göre verilen süre sonrasına ayarlar (örn. '3 seconds'). */
export async function setDeadlineIn(t: TestApp, eventId: string, interval: string) {
  await t.db
    .update(jams)
    .set({ submissionDeadline: sql`now() + ${interval}::interval` })
    .where(eq(jams.eventId, eventId));
}

/** Katılımcı rolü ve etkin katılım kaydı olan, henüz takımı olmayan kişi. */
export async function createParticipant(t: TestApp, eventId: string) {
  const user = await t.createUser();
  await t.grant(user.id, eventId, 'participant');
  const [application] = await t.db
    .insert(applications)
    .values({
      eventId,
      applicantId: user.id,
      // Taslak kaydı yeter: bu modül başvurunun içeriğini okumaz, yalnızca katılım kaydının bağlı olduğu satır gerekir.
      status: 'draft',
      category: 'programmer',
      email: user.email,
    })
    .returning();
  const [participant] = await t.db
    .insert(participants)
    .values({
      eventId,
      userId: user.id,
      applicationId: application!.id,
      category: 'programmer',
      confirmedAt: new Date(),
    })
    .returning();
  return { user, participantId: participant!.id, client: await t.signIn(user) };
}
export type TestParticipant = Awaited<ReturnType<typeof createParticipant>>;

/**
 * Takımlar başka bir ajanın modülünde yazılıyor: burada yalnızca bu modülün okuduğu tablolara doğrudan satır
 * eklenir. Üyeler katılımcı rolüyle ve etkin üyelikle gelir.
 */
export async function createTeam(t: TestApp, eventId: string, memberCount = 2) {
  const members: TestParticipant[] = [];
  for (let index = 0; index < memberCount; index++) members.push(await createParticipant(t, eventId));
  let [generation] = await t.db.select().from(teamGenerations).where(eq(teamGenerations.eventId, eventId));
  if (!generation) {
    [generation] = await t.db
      .insert(teamGenerations)
      .values({
        eventId,
        version: 1,
        status: 'approved',
        seed: 'test',
        rules: { teamCount: 1, programmersPerTeam: 1, designersPerTeam: 0 },
        rosterHash: 'test',
        preview: [],
        createdBy: members[0]!.user.id,
        approvedBy: members[0]!.user.id,
        approvedAt: new Date(),
      })
      .returning();
  }
  const existing = await t.db.select({ id: teams.id }).from(teams).where(eq(teams.eventId, eventId));
  const [team] = await t.db
    .insert(teams)
    .values({
      eventId,
      generationId: generation!.id,
      number: existing.length + 1,
      name: `Takım ${randomUUID().slice(0, 6)}`,
    })
    .returning();
  const rows = await t.db
    .insert(teamMembers)
    .values(
      members.map((member) => ({
        eventId,
        teamId: team!.id,
        participantId: member.participantId,
        category: 'programmer' as const,
        duty: 'Kod',
      })),
    )
    .returning();
  return { teamId: team!.id, name: team!.name, members, memberRowIds: rows.map((row) => row.id) };
}

/** Üyeyi takımdan çıkarır (takım modülünün yapacağı şeyin veritabanı karşılığı). */
export async function leaveTeam(t: TestApp, teamMemberId: string) {
  await t.db.update(teamMembers).set({ leftAt: new Date() }).where(eq(teamMembers.id, teamMemberId));
}

export const gameBody = (overrides: Record<string, unknown> = {}) => ({
  title: 'Cam Odadaki Kedi',
  description: 'Bir kedinin camdan kaçış hikâyesi.',
  genre: 'Bulmaca',
  engine: 'Phaser',
  technologies: 'TypeScript, Phaser; Aseprite',
  instructions: 'Ok tuşlarıyla yürü, boşlukla zıpla.',
  ...overrides,
});

export const gamePath = (eventId: string) => `/api/events/${eventId}/game`;
export const jamPath = (eventId: string) => `/api/events/${eventId}/jam`;

/** Oyun kaydını açar; hata verirse testi durdurur. */
export async function createGame(
  client: TestClient,
  eventId: string,
  overrides: Record<string, unknown> = {},
) {
  const response = await client.put(gamePath(eventId), gameBody(overrides));
  if (response.status !== 200) throw new Error(`Oyun kaydı açılamadı: ${JSON.stringify(response.body)}`);
  return response.body as { id: string; slug: string };
}
