import { eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import {
  criteria,
  criteriaSets,
  eventSettings,
  gameVersions,
  games,
  teamGenerations,
  teamMembers,
  teams,
  users,
} from '../../src/db/schema/index.js';
import type { TestApp, TestClient } from './app.js';
import { TrainingWorld } from './training.js';

/**
 * Jüri ve halk oylaması testlerinin ortak hazırlıkları. Oyun teslimi başka bir modülde yazılıyor: oyun ve
 * sürüm kayıtları burada doğrudan veritabanına eklenir (jüri bu tabloları yalnızca okur).
 */

export const HOUR = 3_600_000;

export const JURY_CRITERIA = [
  { name: 'Oynanış', minScore: 0, maxScore: 10, weight: 50 },
  { name: 'Görsel', minScore: 0, maxScore: 10, weight: 30 },
  { name: 'Özgünlük', minScore: 0, maxScore: 5, weight: 20 },
];

export interface JurySetFixture {
  id: string;
  criteria: { id: string; name: string; minScore: number; maxScore: number; weight: number }[];
}

export async function createJurySet(
  t: TestApp,
  eventId: string,
  options: {
    status?: 'draft' | 'active' | 'retired';
    version?: number;
    criteria?: typeof JURY_CRITERIA;
  } = {},
): Promise<JurySetFixture> {
  const [set] = await t.db
    .insert(criteriaSets)
    .values({
      eventId,
      kind: 'jury',
      version: options.version ?? 1,
      status: options.status ?? 'active',
    })
    .returning({ id: criteriaSets.id });
  const rows = await t.db
    .insert(criteria)
    .values(
      (options.criteria ?? JURY_CRITERIA).map((criterion, position) => ({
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

const generations = new Map<string, string>();
const teamCounters = new Map<string, number>();

export interface GameFixture {
  id: string;
  teamId: string;
  versionId: string;
  title: string;
}

/** Takım + oyun + (istenirse) kesinleşmiş sürüm. `final: false` jüriye henüz gitmemiş oyundur. */
export async function createGame(
  t: TestApp,
  eventId: string,
  options: {
    title?: string;
    status?: 'draft' | 'published' | 'unpublished';
    final?: boolean;
    versionStatus?: 'processing' | 'ready' | 'invalid';
  } = {},
): Promise<GameFixture> {
  const [anyUser] = await t.db.select({ id: users.id }).from(users).limit(1);
  let generationId = generations.get(eventId);
  if (!generationId) {
    const [generation] = await t.db
      .insert(teamGenerations)
      .values({
        eventId,
        version: 1,
        status: 'approved',
        seed: 'test',
        rules: { teamCount: 1, programmersPerTeam: 1, designersPerTeam: 1 },
        rosterHash: 'test',
        preview: [],
        createdBy: anyUser!.id,
      })
      .returning({ id: teamGenerations.id });
    generationId = generation!.id;
    generations.set(eventId, generationId);
  }
  const number = (teamCounters.get(eventId) ?? 0) + 1;
  teamCounters.set(eventId, number);
  const [team] = await t.db
    .insert(teams)
    .values({ eventId, generationId, number, name: `Takım ${number}` })
    .returning({ id: teams.id });
  const title = options.title ?? `Oyun ${number}`;
  const [game] = await t.db
    .insert(games)
    .values({
      eventId,
      teamId: team!.id,
      slug: `oyun-${randomUUID()}`,
      title,
      status: options.status ?? 'draft',
    })
    .returning({ id: games.id });
  const [version] = await t.db
    .insert(gameVersions)
    .values({
      eventId,
      gameId: game!.id,
      version: 1,
      status: options.versionStatus ?? 'ready',
      downloadUrl: 'https://example.com/oyun.zip',
      isFinal: options.final ?? true,
      submittedBy: anyUser!.id,
      submittedAt: new Date(),
    })
    .returning({ id: gameVersions.id });
  return { id: game!.id, teamId: team!.id, versionId: version!.id, title };
}

/** Yeni bir sürüm ekler ve kesin sürümü ona çevirir (eski sürüm kesin olmaktan çıkar). */
export async function finalizeNewVersion(t: TestApp, game: GameFixture) {
  const [submitter] = await t.db.select({ id: users.id }).from(users).limit(1);
  await t.db.update(gameVersions).set({ isFinal: false }).where(eq(gameVersions.gameId, game.id));
  const [version] = await t.db
    .insert(gameVersions)
    .values({
      eventId: (await t.db.select({ eventId: games.eventId }).from(games).where(eq(games.id, game.id)))[0]!
        .eventId,
      gameId: game.id,
      version: 2,
      status: 'ready',
      downloadUrl: 'https://example.com/oyun-2.zip',
      isFinal: true,
      submittedBy: submitter!.id,
      submittedAt: new Date(),
    })
    .returning({ id: gameVersions.id });
  return version!.id;
}

export interface Person {
  id: string;
  email: string;
  client: TestClient;
}

/** Jüri dünyası: yayındaki etkinlik, organizatör, jüri üyeleri ve etkin ölçüt kümesi. */
export async function setupJury(
  t: TestApp,
  options: {
    jurors?: number;
    games?: number;
    set?: boolean;
    settings?: Partial<typeof eventSettings.$inferInsert>;
  } = {},
) {
  const event = await t.createEvent({ status: 'published' });
  if (options.settings) {
    await t.db.update(eventSettings).set(options.settings).where(eq(eventSettings.eventId, event.id));
  }
  const person = async (role: 'organizer' | 'jury', name: string): Promise<Person> => {
    const user = await t.createUser();
    await t.db.update(users).set({ name }).where(eq(users.id, user.id));
    await t.grant(user.id, event.id, role);
    return { ...user, client: await t.signIn(user) };
  };
  const organizer = await person('organizer', 'Organizatör');
  const jurors: Person[] = [];
  for (let index = 0; index < (options.jurors ?? 2); index++)
    jurors.push(await person('jury', `Jüri ${index + 1}`));
  const set = options.set === false ? undefined : await createJurySet(t, event.id);
  const gameList: GameFixture[] = [];
  for (let index = 0; index < (options.games ?? 2); index++) {
    gameList.push(await createGame(t, event.id, { title: `Oyun ${String.fromCharCode(65 + index)}` }));
  }
  return { event, organizer, jurors, set, games: gameList, base: `/api/events/${event.id}` };
}

/** Bir takıma, jüri rolüyle aynı kişi olan bir üye ekler (çıkar çatışması testleri için). */
export async function putJurorOnTeam(t: TestApp, eventId: string, teamId: string) {
  const world = new TrainingWorld(t);
  const member = await world.participant(eventId);
  await t.grant(member.id, eventId, 'jury');
  await t.db.insert(teamMembers).values({
    eventId,
    teamId,
    participantId: member.participantId,
    category: 'programmer',
  });
  return member;
}

/** Bütün ölçütlere (aralıklarına göre) verilen oranda puan: 1 = en yüksek, 0 = en düşük. */
export function scoresAt(set: JurySetFixture, ratio: number | Record<string, number>) {
  return Object.fromEntries(
    set.criteria.map((criterion) => {
      const r = typeof ratio === 'number' ? ratio : (ratio[criterion.name] ?? 0);
      return [criterion.id, Math.round(criterion.minScore + r * (criterion.maxScore - criterion.minScore))];
    }),
  );
}

/** Jüri üyesi, kendi değerlendirmesinin kimliğini API'den bulur. */
export async function evaluationIdFor(juror: Person, base: string, gameTitle: string) {
  const list = await juror.client.get(`${base}/jury/mine`);
  const found = (list.body.items as { id: string; game: { title: string } }[]).find(
    (item) => item.game.title === gameTitle,
  );
  if (!found) throw new Error(`${gameTitle} için değerlendirme yok`);
  return found.id;
}

export async function assignAll(organizer: Person, base: string) {
  const response = await organizer.client.post(`${base}/jury/assignments/auto`);
  if (response.status !== 200) throw new Error(`Otomatik atama başarısız: ${response.status}`);
  return response.body as { assigned: number; skippedConflicts: number };
}

/** Jüri üyesi bir oyunu puanlayıp gönderir. */
export async function scoreAndSubmit(
  juror: Person,
  base: string,
  set: JurySetFixture,
  gameTitle: string,
  ratio: number | Record<string, number>,
  feedback = '',
) {
  const id = await evaluationIdFor(juror, base, gameTitle);
  const response = await juror.client.post(`${base}/jury/mine/${id}/submit`, {
    scores: scoresAt(set, ratio),
    feedback,
  });
  if (response.status !== 204)
    throw new Error(`Gönderim başarısız: ${response.status} ${JSON.stringify(response.body)}`);
  return id;
}
