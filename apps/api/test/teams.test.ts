import { and, eq, isNull } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { readdir } from 'node:fs/promises';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  auditLogs,
  events,
  files,
  participants,
  teamChanges,
  teamGenerations,
  teamMembers,
  teams,
} from '../src/db/schema/index.js';
import { FilesProcessor } from '../src/modules/files/files.processor.js';
import { createTestApp, type TestApp, waitForBlockedQueries } from './support/app.js';
import { addParticipant, PNG, type Person, regrantParticipantRole, seedRoster } from './support/roster.js';

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());

type Seed = Awaited<ReturnType<typeof seedRoster>>;

const base = (eventId: string) => `/api/events/${eventId}`;
const preview = (s: Seed, seed?: string) =>
  s.org.post(`${base(s.eventId)}/teams/generations`, seed ? { seed } : {});
const approve = (s: Seed, generationId: string) =>
  s.org.post(`${base(s.eventId)}/teams/generations/${generationId}/approve`);
const overview = async (s: Seed) => (await s.org.get(`${base(s.eventId)}/teams`)).body;

/** Önizleme + onay: takımları kurar ve her takımın kimlerden oluştuğunu döndürür. */
async function approved(s: Seed) {
  const created = await preview(s);
  expect(created.status).toBe(201);
  const done = await approve(s, created.body.id);
  expect(done.status).toBe(200);
  return overview(s);
}

const written = async (eventId: string) => ({
  generations: await t.db.select().from(teamGenerations).where(eq(teamGenerations.eventId, eventId)),
  teams: await t.db.select().from(teams).where(eq(teams.eventId, eventId)),
  members: await t.db.select().from(teamMembers).where(eq(teamMembers.eventId, eventId)),
  changes: await t.db.select().from(teamChanges).where(eq(teamChanges.eventId, eventId)),
  audit: (await t.db.select().from(auditLogs).where(eq(auditLogs.eventId, eventId))).filter((log) =>
    log.action.startsWith('team'),
  ),
});

const activeMembers = (eventId: string) =>
  t.db
    .select()
    .from(teamMembers)
    .where(and(eq(teamMembers.eventId, eventId), isNull(teamMembers.leftAt)));

const clientOf = (person: Person) => t.signIn({ email: person.email });

describe('kabul testi 10: yetersiz kadroda tutarsız takım üretilmez', () => {
  it('yetersiz tasarımcıda önizleme nedenle reddedilir ve hiçbir şey yazılmaz', async () => {
    const s = await seedRoster(t, { programmers: 4, designers: 1 }); // 2 takım × 1 tasarımcı = 2 gerekir
    const response = await preview(s);
    expect([response.status, response.body.error.code]).toEqual([409, 'INVALID_STATE']);
    expect(response.body.error.message).toContain(
      'Tasarımcı yetersiz: 2 takım × 1 = 2 tasarımcı gerekiyor, 1 var (1 eksik).',
    );
    const rows = await written(s.eventId);
    expect(
      [rows.generations, rows.teams, rows.members, rows.changes, rows.audit].map((r) => r.length),
    ).toEqual([0, 0, 0, 0, 0]);

    // Ekran da nedeni önceden gösterir.
    const view = await overview(s);
    expect(view.feasibility).toMatchObject({
      feasible: false,
      problems: ['Tasarımcı yetersiz: 2 takım × 1 = 2 tasarımcı gerekiyor, 1 var (1 eksik).'],
    });
    expect(view.roster).toEqual({ total: 5, programmers: 4, designers: 1 });
  });

  it('boş kadroda da hata verir', async () => {
    const s = await seedRoster(t, { programmers: 0, designers: 0 });
    const response = await preview(s);
    expect([response.status, response.body.error.code]).toEqual([409, 'INVALID_STATE']);
    expect(response.body.error.message).toContain('Kadroda aktif katılımcı yok.');
  });

  it('onay sırasında kadro yetersiz kalmışsa onay da reddedilir, hiçbir takım yazılmaz', async () => {
    const s = await seedRoster(t, { programmers: 4, designers: 2 });
    const created = await preview(s);
    expect(created.status).toBe(201);
    // Bir tasarımcının katılımı iptal edilir: kadro 4 programcı + 1 tasarımcıya düşer.
    const designer = s.people.find((person) => person.category === 'designer')!;
    const cancelled = await s.org.post(
      `${base(s.eventId)}/admission/participants/${designer.participantId}/cancel`,
      { reason: 'Okuldan ayrıldı' },
    );
    expect(cancelled.status).toBe(200);

    const response = await approve(s, created.body.id);
    expect([response.status, response.body.error.code]).toEqual([409, 'INVALID_STATE']);
    expect(response.body.error.message).toContain('Tasarımcı yetersiz');
    const rows = await written(s.eventId);
    expect(rows.teams).toHaveLength(0);
    expect(rows.members).toHaveLength(0);
    expect(rows.generations.map((generation) => generation.status)).toEqual(['preview']);
    expect(rows.audit.map((log) => log.action)).not.toContain('team_generation.approved');
  });
});

describe('önizleme ve dağılım', () => {
  it('dağılım kurala uyar ve her aktif katılımcı tam bir takımdadır; ayrılmış kişi kadroya girmez', async () => {
    const s = await seedRoster(t, {
      programmers: 5,
      designers: 3,
      rules: { teamCount: 2, programmersPerTeam: 2, designersPerTeam: 1 },
    });
    // Kadro 5 programcı + 3 tasarımcı; biri ayrılırsa 5 + 2 kalır.
    const leaver = s.people.find((person) => person.category === 'designer')!;
    expect(
      (await (await clientOf(leaver)).post(`${base(s.eventId)}/participation/leave`, { reason: 'Vazgeçti' }))
        .status,
    ).toBe(200);

    const view = await approved(s);
    const everyone = s.people.filter((person) => person.participantId !== leaver.participantId);
    const members = await activeMembers(s.eventId);
    expect(members).toHaveLength(everyone.length);
    expect(new Set(members.map((member) => member.participantId))).toEqual(
      new Set(everyone.map((person) => person.participantId)),
    );
    expect(members.map((member) => member.participantId)).not.toContain(leaver.participantId);

    expect(view.approved).toBe(true);
    expect(view.teams).toHaveLength(2);
    for (const team of view.teams) {
      expect(team.programmers).toBeGreaterThanOrEqual(2);
      expect(team.designers).toBeGreaterThanOrEqual(1);
      expect(team.short).toEqual({ programmers: 0, designers: 0 });
    }
    // 5 programcı iki takıma 3 + 2 dağılır: fazlalık atılmaz.
    expect(view.teams.map((team: { programmers: number }) => team.programmers).sort()).toEqual([2, 3]);
    expect(view.unassigned).toEqual([]);
  });

  it('aynı tohum aynı sonucu verir; yeniden oluşturmak eskisini geçersiz kılar, yeni tohum seçer', async () => {
    const s = await seedRoster(t, { programmers: 4, designers: 2 });
    const first = await preview(s, 'sabit-tohum');
    const second = await preview(s, 'sabit-tohum');
    expect([first.status, second.status]).toEqual([201, 201]);
    const rows = (await written(s.eventId)).generations.sort((a, b) => a.version - b.version);
    expect(rows.map((row) => [row.version, row.status])).toEqual([
      [1, 'discarded'],
      [2, 'preview'],
    ]);
    expect(rows[1]!.preview).toEqual(rows[0]!.preview);
    expect(rows[1]!.seed).toBe('sabit-tohum');
    expect(rows[1]!.rosterHash).toBe(rows[0]!.rosterHash);

    const third = await preview(s); // tohum verilmedi: yenisi rastgele seçilir
    expect(third.body.version).toBe(3);
    expect(third.body.seed).not.toBe('sabit-tohum');
    const view = await overview(s);
    expect(view.preview).toMatchObject({ id: third.body.id, version: 3, stale: null });
    expect(view.generations.map((generation: { status: string }) => generation.status)).toEqual([
      'preview',
      'discarded',
      'discarded',
    ]);

    // Eski önizleme artık onaylanamaz.
    const old = await approve(s, first.body.id);
    expect([old.status, old.body.error.code]).toEqual([409, 'INVALID_STATE']);
    expect(old.body.error.message).toContain('yenisiyle değiştirildi');
    expect((await written(s.eventId)).teams).toHaveLength(0);
  });

  it('onaylanınca tek onaylı nesil olur; sonrasında yeni önizleme açılmaz, tekrar onay reddedilir', async () => {
    const s = await seedRoster(t, { programmers: 4, designers: 2 });
    const created = await preview(s);
    const done = await approve(s, created.body.id);
    expect(done.body).toMatchObject({ generationId: created.body.id, teams: 2, participants: 6 });

    const again = await approve(s, created.body.id);
    expect([again.status, again.body.error.code]).toEqual([409, 'INVALID_STATE']);
    const blocked = await preview(s);
    expect([blocked.status, blocked.body.error.code]).toEqual([409, 'INVALID_STATE']);
    expect(blocked.body.error.message).toContain('zaten onaylandı');

    const rows = await written(s.eventId);
    expect(rows.generations.filter((generation) => generation.status === 'approved')).toHaveLength(1);
    expect(rows.teams.map((team) => team.name).sort()).toEqual(['Takım 1', 'Takım 2']);
    const approvedGeneration = rows.generations.find((generation) => generation.status === 'approved')!;
    expect(approvedGeneration).toMatchObject({ approvedBy: s.organizer.id });
    expect(approvedGeneration.approvedAt).not.toBeNull();
    expect(rows.audit.map((log) => log.action).sort()).toEqual([
      'team_generation.approved',
      'team_generation.previewed',
    ]);

    expect((await approve(s, randomUUID())).status).toBe(404);
  });
});

describe('onay: kadro değiştiyse reddedilir', () => {
  it('önizlemeden sonra katılımcı eklenirse onay reddedilir; yeniden oluşturunca geçer', async () => {
    const s = await seedRoster(t, { programmers: 4, designers: 2 });
    const created = await preview(s);
    const late = await addParticipant(t, s.eventId, 'programmer', 'Geç Gelen');

    const stale = await overview(s);
    expect(stale.preview.stale).toContain('Kadro');
    const response = await approve(s, created.body.id);
    expect([response.status, response.body.error.code]).toEqual([409, 'CONFLICT']);
    expect(response.body.error.message).toContain('Kadro değişti');
    const rows = await written(s.eventId);
    expect(rows.teams).toHaveLength(0);
    expect(rows.members).toHaveLength(0);
    expect(rows.generations.map((generation) => generation.status)).toEqual(['preview']);

    const fresh = await preview(s);
    expect((await approve(s, fresh.body.id)).status).toBe(200);
    const members = await activeMembers(s.eventId);
    expect(members).toHaveLength(7);
    expect(members.map((member) => member.participantId)).toContain(late.participantId);
  });

  it('önizlemeden sonra takım kuralı değişirse onay reddedilir', async () => {
    const s = await seedRoster(t, { programmers: 4, designers: 2 });
    const created = await preview(s);
    const settings = await s.org.patch(`${base(s.eventId)}/settings`, { teamCount: 1 });
    expect(settings.status).toBe(204);
    const response = await approve(s, created.body.id);
    expect([response.status, response.body.error.code]).toEqual([409, 'CONFLICT']);
    expect(response.body.error.message).toContain('kuralları değişti');
    expect((await written(s.eventId)).teams).toHaveLength(0);
  });

  it('aynı önizlemeyi aynı anda onaylayan iki istekten yalnızca biri geçer', async () => {
    const s = await seedRoster(t, { programmers: 4, designers: 2 });
    const created = await preview(s);
    const pending = await t.db.transaction(async (tx) => {
      await tx.select().from(events).where(eq(events.id, s.eventId)).for('no key update');
      const requests = [1, 2].map(() => approve(s, created.body.id));
      await waitForBlockedQueries(t.db, 2);
      return requests;
    });
    const responses = await Promise.all(pending);
    expect(responses.map((response) => response.status).sort()).toEqual([200, 409]);
    expect(responses.find((response) => response.status === 409)!.body.error.code).toBe('INVALID_STATE');
    const rows = await written(s.eventId);
    expect(rows.teams).toHaveLength(2);
    expect(rows.members).toHaveLength(6);
    expect(rows.generations.filter((generation) => generation.status === 'approved')).toHaveLength(1);
  });

  it('önizlemeden sonra katılımcı ayrılırsa onay reddedilir', async () => {
    const s = await seedRoster(t, { programmers: 5, designers: 2 });
    const created = await preview(s);
    const leaver = s.people[0]!;
    const left = await (
      await clientOf(leaver)
    ).post(`${base(s.eventId)}/participation/leave`, { reason: 'Vazgeçti' });
    expect(left.status).toBe(200);

    const response = await approve(s, created.body.id);
    expect([response.status, response.body.error.code]).toEqual([409, 'CONFLICT']);
    expect(response.body.error.message).toContain('Kadro değişti');
    expect((await written(s.eventId)).members).toHaveLength(0);
  });

  it('onay kadroyu okurken ayrılan katılımcı: onay biter, ayrılma sonra işlenir ve üyelik kapanır', async () => {
    const s = await seedRoster(t, { programmers: 5, designers: 2 });
    const created = await preview(s);
    const leaver = s.people[0]!;
    const leaverClient = await clientOf(leaver);
    // Test, ayrılacak kişinin katılımcı satırını tutar: onay kadroyu okurken (paylaşımlı kilit) bu satırda bekler,
    // ardından gelen ayrılma isteği de aynı satırı beklemeye girer. Kilit bırakılınca onay önce biter.
    const [approval, leave] = await t.db.transaction(async (tx) => {
      await tx.select().from(participants).where(eq(participants.id, leaver.participantId)).for('update');
      const approving = approve(s, created.body.id);
      await waitForBlockedQueries(t.db, 1);
      const leaving = leaverClient.post(`${base(s.eventId)}/participation/leave`, { reason: 'Vazgeçti' });
      await waitForBlockedQueries(t.db, 2);
      return [approving, leaving];
    });
    const [approvalResult, leaveResult] = await Promise.all([approval, leave]);
    expect([approvalResult.status, leaveResult.status]).toEqual([200, 200]);

    const members = await t.db.select().from(teamMembers).where(eq(teamMembers.eventId, s.eventId));
    expect(members).toHaveLength(7);
    // Ayrılan kişi bir takımın aktif üyesi kalmaz; kimse eksik ya da çift de kalmaz.
    const active = members.filter((member) => member.leftAt === null);
    expect(active).toHaveLength(6);
    expect(active.map((member) => member.participantId)).not.toContain(leaver.participantId);
    expect(new Set(active.map((member) => member.participantId)).size).toBe(6);
    expect((await written(s.eventId)).changes).toHaveLength(1);
  });
});

describe('yetki', () => {
  it('organizatör olmayan önizleme, onay ve taşıma yapamaz; başka etkinliğin kişileri de giremez', async () => {
    const s = await seedRoster(t, { programmers: 4, designers: 2 });
    const created = await preview(s);
    const member = await clientOf(s.people[0]!);
    const other = await seedRoster(t, { programmers: 4, designers: 2 });
    const outsiders = [
      member, // bu etkinliğin katılımcısı
      other.org, // başka etkinliğin organizatörü
      await clientOf(other.people[0]!), // başka etkinliğin katılımcısı
    ];
    const targets = [
      ['GET', `${base(s.eventId)}/teams`],
      ['POST', `${base(s.eventId)}/teams/generations`],
      ['POST', `${base(s.eventId)}/teams/generations/${created.body.id}/approve`],
      ['POST', `${base(s.eventId)}/teams/members/move`],
    ] as const;
    for (const client of outsiders) {
      for (const [method, path] of targets) {
        const response = await client.request(method, path, method === 'GET' ? undefined : {});
        expect(response.status, `${method} ${path}`).toBe(403);
      }
    }
    expect((await written(s.eventId)).teams).toHaveLength(0);

    // Başka etkinliğin katılımcısı bu etkinliğin takım alanına da giremez.
    const stranger = await clientOf(other.people[0]!);
    expect((await stranger.get(`${base(s.eventId)}/my/team`)).status).toBe(403);
    expect((await stranger.get(`${base(s.eventId)}/my/creative-inputs`)).status).toBe(403);
  });
});

describe('kabul testi 12: ayrılan üyenin yetkileri güncellenir', () => {
  it('ayrılan katılımcının takım üyeliği kapanır, takım alanına erişimi kalmaz, geçmişe yazılır', async () => {
    const s = await seedRoster(t, { programmers: 5, designers: 2 });
    const view = await approved(s);
    const leaver = s.people.find((person) => person.category === 'designer')!;
    const client = await clientOf(leaver);
    expect((await client.get(`${base(s.eventId)}/my/team`)).status).toBe(200);
    const teamOfLeaver = view.teams.find((team: { members: { participantId: string }[] }) =>
      team.members.some((member) => member.participantId === leaver.participantId),
    );

    const left = await client.post(`${base(s.eventId)}/participation/leave`, { reason: 'Başka işim çıktı' });
    expect(left.status).toBe(200);

    const [closed] = await t.db
      .select()
      .from(teamMembers)
      .where(eq(teamMembers.participantId, leaver.participantId));
    expect(closed!.leftAt).not.toBeNull();
    expect((await activeMembers(s.eventId)).map((member) => member.participantId)).not.toContain(
      leaver.participantId,
    );
    const [change] = await t.db
      .select()
      .from(teamChanges)
      .where(eq(teamChanges.participantId, leaver.participantId));
    expect(change).toMatchObject({ fromTeamId: teamOfLeaver.id, toTeamId: null, changedBy: leaver.userId });
    expect(change!.reason).toContain('Başka işim çıktı');

    // Rol satırı kalkar: kapıda reddedilir.
    for (const [method, path, body] of [
      ['GET', `${base(s.eventId)}/my/team`, undefined],
      ['PATCH', `${base(s.eventId)}/my/team`, { bio: 'Hâlâ buradayım' }],
      ['PATCH', `${base(s.eventId)}/my/team/members/${leaver.participantId}`, { duty: 'Sanat' }],
      ['GET', `${base(s.eventId)}/my/creative-inputs`, undefined],
    ] as const) {
      expect((await client.request(method, path, body)).status, `${method} ${path}`).toBe(403);
    }

    // Rol satırı bir şekilde geri gelse bile yetki veritabanından okunur: katılımcı artık aktif değil.
    await regrantParticipantRole(t, leaver.userId, s.eventId);
    expect((await client.get(`${base(s.eventId)}/my/team`)).status).toBe(403);
    expect((await client.patch(`${base(s.eventId)}/my/team`, { bio: 'Hâlâ buradayım' })).status).toBe(403);
    expect((await t.db.select().from(teams).where(eq(teams.id, teamOfLeaver.id)))[0]!.bio).toBe('');

    const after = await overview(s);
    const team = after.teams.find((item: { id: string }) => item.id === teamOfLeaver.id);
    expect(team.members.map((member: { participantId: string }) => member.participantId)).not.toContain(
      leaver.participantId,
    );
    expect(team.short.designers).toBe(1); // takım kuralın altına düştü
    expect(after.changes[0]).toMatchObject({
      participantName: leaver.fullName,
      fromTeam: teamOfLeaver.name,
      toTeam: null,
    });
  });

  it('organizatör katılımı iptal edince de üyelik kapanır; yedekten gelen kişi takıma eklenir, taşıma geçmişe yazılır', async () => {
    const s = await seedRoster(t, { programmers: 4, designers: 2 });
    const view = await approved(s);
    const removed = s.people.find((person) => person.category === 'designer')!;
    const teamOfRemoved = view.teams.find((team: { members: { participantId: string }[] }) =>
      team.members.some((member) => member.participantId === removed.participantId),
    );
    const cancelled = await s.org.post(
      `${base(s.eventId)}/admission/participants/${removed.participantId}/cancel`,
      { reason: 'Devamsızlık' },
    );
    expect(cancelled.status).toBe(200);
    const [change] = await t.db
      .select()
      .from(teamChanges)
      .where(eq(teamChanges.participantId, removed.participantId));
    expect(change!.reason).toBe('Katılım iptal edildi. Devamsızlık');
    expect(change!.changedBy).toBe(s.organizer.id);

    // Ayrılan kişi yedekten gelen yeni katılımcıyla değiştirilir; yeni kişi önce "takımsız" görünür.
    const replacement = await addParticipant(t, s.eventId, 'designer', 'Yedekten Gelen');
    const before = await overview(s);
    expect(before.unassigned).toEqual([
      { participantId: replacement.participantId, fullName: 'Yedekten Gelen', category: 'designer' },
    ]);
    const replacementClient = await clientOf(replacement);
    expect((await replacementClient.get(`${base(s.eventId)}/my/team`)).status).toBe(404);

    const moved = await s.org.post(`${base(s.eventId)}/teams/members/move`, {
      participantId: replacement.participantId,
      toTeamId: teamOfRemoved.id,
      reason: 'Ayrılan tasarımcının yerine geldi',
    });
    expect([moved.status, moved.body]).toEqual([200, { ruleBreaks: [] }]);
    const after = await overview(s);
    expect(after.unassigned).toEqual([]);
    expect(after.teams.find((team: { id: string }) => team.id === teamOfRemoved.id).short).toEqual({
      programmers: 0,
      designers: 0,
    });
    expect((await replacementClient.get(`${base(s.eventId)}/my/team`)).body.team.id).toBe(teamOfRemoved.id);
    const [added] = await t.db
      .select()
      .from(teamChanges)
      .where(eq(teamChanges.participantId, replacement.participantId));
    expect(added).toMatchObject({ fromTeamId: null, toTeamId: teamOfRemoved.id });

    // Ayrılmış kişi geri eklenemez.
    const back = await s.org.post(`${base(s.eventId)}/teams/members/move`, {
      participantId: removed.participantId,
      toTeamId: teamOfRemoved.id,
      reason: 'Yanlışlıkla geri eklemek',
    });
    expect([back.status, back.body.error.code]).toEqual([409, 'INVALID_STATE']);
  });
});

describe('gerekçeli elle taşıma', () => {
  /** 5 programcı + 2 tasarımcı: bir takımda 3 programcı (fazlalık), ötekinde 2. */
  async function seededTeams() {
    const s = await seedRoster(t, { programmers: 5, designers: 2 });
    const view = await approved(s);
    const surplus = view.teams.find((team: { programmers: number }) => team.programmers === 3);
    const exact = view.teams.find((team: { programmers: number }) => team.programmers === 2);
    return { s, view, surplus, exact };
  }

  it('gerekçesiz ya da kısa gerekçeli taşıma reddedilir, hiçbir şey değişmez', async () => {
    const { s, surplus, exact } = await seededTeams();
    const mover = surplus.members.find((member: { category: string }) => member.category === 'programmer');
    const changesBefore = (await written(s.eventId)).changes.length;
    for (const body of [
      { participantId: mover.participantId, toTeamId: exact.id },
      { participantId: mover.participantId, toTeamId: exact.id, reason: '' },
      { participantId: mover.participantId, toTeamId: exact.id, reason: 'x' },
    ]) {
      const response = await s.org.post(`${base(s.eventId)}/teams/members/move`, body);
      expect([response.status, response.body.error.code]).toEqual([400, 'VALIDATION_FAILED']);
      expect(response.body.error.fields.reason).toBeDefined();
    }
    const rows = await written(s.eventId);
    expect(rows.changes).toHaveLength(changesBefore);
    expect(
      (await activeMembers(s.eventId)).find((m) => m.participantId === mover.participantId)!.teamId,
    ).toBe(surplus.id);
  });

  it('gerekçeli taşıma geçmişe ve denetim kaydına yazılır; fazlalığı olan takımdan taşımak kuralı bozmaz', async () => {
    const { s, surplus, exact } = await seededTeams();
    const mover = surplus.members.find((member: { category: string }) => member.category === 'programmer');
    const reason = 'İki takımın büyüklüğünü eşitlemek için';
    const response = await s.org.post(`${base(s.eventId)}/teams/members/move`, {
      participantId: mover.participantId,
      toTeamId: exact.id,
      reason,
    });
    expect([response.status, response.body]).toEqual([200, { ruleBreaks: [] }]);

    const rows = await written(s.eventId);
    expect(rows.changes).toHaveLength(1);
    expect(rows.changes[0]).toMatchObject({
      participantId: mover.participantId,
      fromTeamId: surplus.id,
      toTeamId: exact.id,
      reason,
      changedBy: s.organizer.id,
    });
    const moves = rows.audit.filter((log) => log.action === 'team_member.moved');
    expect(moves).toHaveLength(1);
    expect(moves[0]).toMatchObject({ reason, actorId: s.organizer.id });
    const members = await t.db
      .select()
      .from(teamMembers)
      .where(eq(teamMembers.participantId, mover.participantId));
    expect(members.map((member) => [member.teamId === surplus.id, member.leftAt === null])).toEqual(
      expect.arrayContaining([
        [true, false],
        [false, true],
      ]),
    );

    const after = await overview(s);
    expect(after.changes[0]).toMatchObject({ participantName: mover.fullName, reason });
    // Zaten bulunduğu takıma taşıma anlamsızdır.
    const same = await s.org.post(`${base(s.eventId)}/teams/members/move`, {
      participantId: mover.participantId,
      toTeamId: exact.id,
      reason: 'Aynı takıma taşımak',
    });
    expect([same.status, same.body.error.code]).toEqual([409, 'INVALID_STATE']);
  });

  it('takım kuralını bozan taşıma varsayılan olarak reddedilir; bilerek yapılırsa uyarı denetim kaydına yazılır', async () => {
    const { s, surplus, exact } = await seededTeams();
    // Kuralın tam karşılandığı takımdan (2 programcı) bir programcı alınırsa takım 1'e düşer.
    const mover = exact.members.find((member: { category: string }) => member.category === 'programmer');
    const body = {
      participantId: mover.participantId,
      toTeamId: surplus.id,
      reason: 'Dengesizliği düzeltmek',
    };

    const refused = await s.org.post(`${base(s.eventId)}/teams/members/move`, body);
    expect([refused.status, refused.body.error.code]).toEqual([409, 'INVALID_STATE']);
    expect(refused.body.error.message).toContain('takım kuralını bozar');
    expect(refused.body.error.message).toContain(`${exact.name} takımında programcı sayısı en az 2 olmalı`);
    expect((await written(s.eventId)).changes).toHaveLength(0);
    expect(
      (await activeMembers(s.eventId)).find((m) => m.participantId === mover.participantId)!.teamId,
    ).toBe(exact.id);

    const allowed = await s.org.post(`${base(s.eventId)}/teams/members/move`, {
      ...body,
      acknowledgeRuleBreak: true,
    });
    expect(allowed.status).toBe(200);
    expect(allowed.body.ruleBreaks).toHaveLength(1);
    const rows = await written(s.eventId);
    expect(rows.changes).toHaveLength(1);
    const [log] = rows.audit.filter((entry) => entry.action === 'team_member.moved');
    expect(log!.details).toMatchObject({ ruleBreaks: allowed.body.ruleBreaks });
    const after = await overview(s);
    expect(after.teams.find((team: { id: string }) => team.id === exact.id).short.programmers).toBe(1);
  });

  it('olmayan ya da başka etkinliğin takımına ve kişisine taşıma yapılamaz', async () => {
    const { s, exact, surplus } = await seededTeams();
    const other = await seedRoster(t, { programmers: 4, designers: 2 });
    const otherView = await approved(other);
    const mover = surplus.members[0];
    const bad = [
      { participantId: mover.participantId, toTeamId: otherView.teams[0].id }, // başka etkinliğin takımı
      { participantId: other.people[0]!.participantId, toTeamId: exact.id }, // başka etkinliğin kişisi
    ];
    for (const body of bad) {
      const response = await s.org.post(`${base(s.eventId)}/teams/members/move`, {
        ...body,
        reason: 'Başka etkinliğe taşımak',
      });
      expect([response.status, response.body.error.code]).toEqual([404, 'NOT_FOUND']);
    }
    expect((await written(s.eventId)).changes).toHaveLength(0);
  });
});

describe('takım profili ve özel çalışma alanı', () => {
  async function twoTeams() {
    const s = await seedRoster(t, { programmers: 4, designers: 2 });
    const view = await approved(s);
    const [a, b] = view.teams;
    const person = (team: { members: { participantId: string }[] }, index = 0) =>
      s.people.find((candidate) => candidate.participantId === team.members[index]!.participantId)!;
    return { s, a, b, person };
  }

  it('üye kendi takımının profilini düzenler; başka takım değişmez, çalışma alanı yalnızca kendi takımını gösterir', async () => {
    const { s, a, b, person } = await twoTeams();
    const memberA = await clientOf(person(a));
    const memberB = await clientOf(person(b));

    const workspace = await memberA.get(`${base(s.eventId)}/my/team`);
    expect(workspace.status).toBe(200);
    expect(workspace.body.team).toMatchObject({ id: a.id, name: 'Takım 1', logo: null, repositoryUrl: null });
    expect(workspace.body.members).toHaveLength(3);
    const emails = JSON.stringify(workspace.body);
    expect(emails).not.toContain('@'); // e-posta ve iletişim bilgisi dönmez
    expect(workspace.body.members.map((m: { participantId: string }) => m.participantId).sort()).toEqual(
      a.members.map((m: { participantId: string }) => m.participantId).sort(),
    );

    const saved = await memberA.patch(`${base(s.eventId)}/my/team`, {
      name: 'Kuzey Yıldızı',
      bio: 'Kısa bir tanıtım.',
      repositoryUrl: 'https://github.com/ornek/oyun.git/',
    });
    expect(saved.status).toBe(204);
    const [row] = await t.db.select().from(teams).where(eq(teams.id, a.id));
    expect(row).toMatchObject({
      name: 'Kuzey Yıldızı',
      bio: 'Kısa bir tanıtım.',
      repositoryUrl: 'https://github.com/ornek/oyun',
    });
    const [untouched] = await t.db.select().from(teams).where(eq(teams.id, b.id));
    expect(untouched).toMatchObject({ name: 'Takım 2', bio: '', repositoryUrl: null });
    expect((await written(s.eventId)).audit.filter((log) => log.action === 'team.updated')).toHaveLength(1);

    // B takımının üyesi yalnızca kendi takımını görür ve düzenler.
    const mine = await memberB.get(`${base(s.eventId)}/my/team`);
    expect(mine.body.team.id).toBe(b.id);
    expect(JSON.stringify(mine.body)).not.toContain('Kuzey Yıldızı');
    await memberB.patch(`${base(s.eventId)}/my/team`, { bio: 'B takımının tanıtımı' });
    expect((await t.db.select().from(teams).where(eq(teams.id, a.id)))[0]!.bio).toBe('Kısa bir tanıtım.');

    // Başka takımın üyesinin görevi değiştirilemez.
    const foreign = a.members[0].participantId;
    expect(
      (await memberB.patch(`${base(s.eventId)}/my/team/members/${foreign}`, { duty: 'Yönetici' })).status,
    ).toBe(404);
  });

  it('takım adı etkinlikte tekildir (harf büyüklüğü fark etmez); depo bağlantısı yalnızca GitHub deposu olabilir', async () => {
    const { s, a, b, person } = await twoTeams();
    const memberA = await clientOf(person(a));
    const memberB = await clientOf(person(b));
    await memberA.patch(`${base(s.eventId)}/my/team`, { name: 'Işık Oyunları' });

    const duplicate = await memberB.patch(`${base(s.eventId)}/my/team`, { name: 'ışık oyunları' });
    expect([duplicate.status, duplicate.body.error.code]).toEqual([400, 'VALIDATION_FAILED']);
    expect(duplicate.body.error.fields.name).toBeDefined();
    expect((await t.db.select().from(teams).where(eq(teams.id, b.id)))[0]!.name).toBe('Takım 2');

    for (const bad of [
      { repositoryUrl: 'https://gitlab.com/a/b' },
      { repositoryUrl: 'http://github.com/a/b' },
      { repositoryUrl: 'https://github.com/a' },
      { repositoryUrl: 'https://github.com/a/b/issues' },
      { repositoryUrl: 'javascript:alert(1)' },
      { name: 'x' },
      { bio: 'a'.repeat(501) },
      {},
    ]) {
      const response = await memberB.patch(`${base(s.eventId)}/my/team`, bad);
      expect([response.status, response.body.error.code], JSON.stringify(bad)).toEqual([
        400,
        'VALIDATION_FAILED',
      ]);
    }
    // Boş bağlantı alanı temizler.
    await memberB.patch(`${base(s.eventId)}/my/team`, { repositoryUrl: 'https://github.com/a/b' });
    expect((await memberB.patch(`${base(s.eventId)}/my/team`, { repositoryUrl: '' })).status).toBe(204);
    expect((await t.db.select().from(teams).where(eq(teams.id, b.id)))[0]!.repositoryUrl).toBeNull();
  });

  it('üye takım arkadaşının görevini yazar; takımsız katılımcı ve organizatör çalışma alanını göremez', async () => {
    const { s, a, person } = await twoTeams();
    const memberA = await clientOf(person(a));
    const mate = a.members[1].participantId;
    expect(
      (await memberA.patch(`${base(s.eventId)}/my/team/members/${mate}`, { duty: 'Oyun mekaniği' })).status,
    ).toBe(204);
    const seen = (await memberA.get(`${base(s.eventId)}/my/team`)).body.members.find(
      (m: { participantId: string }) => m.participantId === mate,
    );
    expect(seen.duty).toBe('Oyun mekaniği');
    expect(
      (await memberA.patch(`${base(s.eventId)}/my/team/members/${mate}`, { duty: 'x'.repeat(101) })).status,
    ).toBe(400);

    const unassigned = await addParticipant(t, s.eventId, 'programmer', 'Takımsız');
    const lone = await clientOf(unassigned);
    for (const [method, path, body] of [
      ['GET', `${base(s.eventId)}/my/team`, undefined],
      ['PATCH', `${base(s.eventId)}/my/team`, { bio: 'Girmeye çalışıyorum' }],
      ['PATCH', `${base(s.eventId)}/my/team/members/${mate}`, { duty: 'Sızma' }],
    ] as const) {
      expect((await lone.request(method, path, body)).status, `${method} ${path}`).toBe(404);
    }
    // Organizatör takım alanına katılımcı olarak girmez; organizatör ekranı kendi uçlarından bakar.
    expect((await s.org.get(`${base(s.eventId)}/my/team`)).status).toBe(403);
    expect((await t.db.select().from(teams).where(eq(teams.id, a.id)))[0]!.bio).toBe('');
  });

  it('arşivlenen etkinlikte takım alanı okunur ama değiştirilemez', async () => {
    const { s, a, person } = await twoTeams();
    const memberA = await clientOf(person(a));
    await t.db.update(events).set({ status: 'archived' }).where(eq(events.id, s.eventId));
    expect((await memberA.get(`${base(s.eventId)}/my/team`)).status).toBe(200);
    const response = await memberA.patch(`${base(s.eventId)}/my/team`, { bio: 'Arşivde değişiklik' });
    expect([response.status, response.body.error.code]).toEqual([409, 'INVALID_STATE']);
  });

  it('logo: yalnızca kendi takımına yüklenir, taranana kadar bekler; takımsız kişi yükleyemez, görsel olmayan dosya reddedilir', async () => {
    const { s, a, b, person } = await twoTeams();
    const memberA = await clientOf(person(a));
    const path = `${base(s.eventId)}/my/team/logo`;

    const uploaded = await memberA.upload(path, { name: 'logo.png', content: PNG });
    expect(uploaded.status).toBe(201);
    expect(uploaded.body.status).toBe('quarantined');
    const fileId: string = uploaded.body.fileId;
    expect((await memberA.get(`${base(s.eventId)}/my/team`)).body.team.logo).toEqual({
      fileId,
      status: 'quarantined',
    });
    expect((await t.db.select().from(teams).where(eq(teams.id, b.id)))[0]!.logoFileId).toBeNull();

    await t.app.get(FilesProcessor).process({ fileId }, { isLast: false });
    expect((await memberA.get(`${base(s.eventId)}/my/team`)).body.team.logo).toEqual({
      fileId,
      status: 'clean',
    });
    const download = await t.client().get(`/api/public/files/${fileId}`);
    expect(download.status).toBe(200);
    expect(download.bytes.equals(PNG)).toBe(true);

    // Görsel olmayan dosya ve takımsız kişi: hiçbir dosya kaydı ya da diskte dosya kalmaz.
    const lone = await clientOf(await addParticipant(t, s.eventId, 'designer', 'Takımsız Tasarımcı'));
    const filesBefore = (await t.db.select().from(files).where(eq(files.eventId, s.eventId))).length;
    const storedBefore = await readdir(t.env.STORAGE_DIR);
    const pdf = await memberA.upload(path, { name: 'logo.png', content: Buffer.from('%PDF-1.4\n%%EOF\n') });
    expect([pdf.status, pdf.body.error.code]).toEqual([422, 'FILE_REJECTED']);
    const refused = await lone.upload(path, { name: 'logo.png', content: PNG });
    expect(refused.status).toBe(404);
    expect((await t.db.select().from(files).where(eq(files.eventId, s.eventId))).length).toBe(filesBefore);
    expect(await readdir(t.env.STORAGE_DIR)).toEqual(storedBefore);
  });
});
