import { WORKSPACE_LIMITS } from '@gamejam/shared';
import { and, eq, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, it } from 'vitest';
import {
  devlogs,
  emailDeliveries,
  events,
  notifications,
  teams,
  teamTasks,
  users,
} from '../src/db/schema/index.js';
import { createTestApp, type TestApp, waitForBlockedQueries } from './support/app.js';
import { createParticipant, createTeam, leaveTeam } from './support/jam.js';

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());

const eventPath = (eventId: string) => `/api/events/${eventId}`;
const teamPath = (eventId: string) => `${eventPath(eventId)}/my/team`;
const taskInput = { title: 'Sokak lambası', description: 'Işık geçişini hazırla' };
const logInput = { title: 'İlk deneme', body: '<p>Lambalar hazır.</p>' };
const ticketInput = { subject: 'Oyun salonu', body: 'Salonu ne zaman kullanabiliriz?' };

function errorOf(response: { status: number; body: { error: { code: string; message: string } } }) {
  return [response.status, response.body.error.code, response.body.error.message];
}

async function staff(eventId: string, role: 'instructor' | 'assistant' | 'organizer' | 'jury') {
  const user = await t.createUser();
  await t.grant(user.id, eventId, role);
  return { ...user, client: await t.signIn(user) };
}

it('görevleri etkin takıma sınırlar ve ayrılan üyenin atamasını boş gösterir', async () => {
  const event = await t.createEvent({ status: 'published' });
  const otherEvent = await t.createEvent({ status: 'published' });
  const team = await createTeam(t, event.id);
  const outsider = await createTeam(t, event.id, 1);
  const otherTeam = await createTeam(t, otherEvent.id, 1);
  const teamless = await createParticipant(t, event.id);
  const member = team.members[0]!.client;
  const teammate = team.members[1]!.client;
  const foreign = outsider.members[0]!.client;
  const tasks = teamPath(event.id) + '/tasks';
  const created = await member.post(tasks, { ...taskInput, assigneeId: team.memberRowIds[1] });
  expect(created.status).toBe(201);
  const id = created.body.id as string;
  const path = `${tasks}/${id}`;

  expect((await teammate.patch(path, { status: 'done' })).status).toBe(204);
  expect((await member.get(tasks)).body.items).toEqual([
    expect.objectContaining({ ...taskInput, id, status: 'done', assigneeId: team.memberRowIds[1] }),
  ]);
  expect((await foreign.get(tasks)).body.items).toEqual([]);
  expect((await teamless.client.get(tasks)).status).toBe(404);
  expect((await t.client().get(tasks)).status).toBe(401);
  const noRole = await t.signIn(await t.createUser());
  expect((await noRole.get(tasks)).status).toBe(403);
  expect((await noRole.post(tasks, taskInput)).status).toBe(403);
  expect((await otherTeam.members[0]!.client.get(tasks)).status).toBe(403);
  expect(
    (await otherTeam.members[0]!.client.patch(`${teamPath(otherEvent.id)}/tasks/${id}`, { status: 'done' }))
      .status,
  ).toBe(404);

  const missing = await foreign.patch(`${tasks}/${randomUUID()}`, { status: 'todo' });
  const concealed = await foreign.patch(path, { status: 'todo' });
  expect(concealed.status).toBe(404);
  expect(errorOf(concealed)).toEqual(errorOf(missing));
  expect((await foreign.delete(path)).status).toBe(404);
  for (const assigneeId of [outsider.memberRowIds[0], otherTeam.memberRowIds[0], randomUUID()]) {
    expect((await member.patch(path, { assigneeId })).status).toBe(404);
  }

  await leaveTeam(t, team.memberRowIds[1]!);
  for (const segment of ['tasks', 'devlogs', 'support-tickets']) {
    expect((await teammate.get(`${teamPath(event.id)}/${segment}`)).status).toBe(404);
  }
  expect((await teammate.patch(path, { status: 'todo' })).status).toBe(404);
  expect((await member.patch(path, { assigneeId: team.memberRowIds[1] })).status).toBe(404);
  expect((await member.get(tasks)).body.items).toEqual([
    expect.objectContaining({ id, assigneeId: null, status: 'done' }),
  ]);
  expect((await member.patch(path, { title: 'Son lamba', assigneeId: null })).status).toBe(204);
  expect((await member.delete(path)).status).toBe(204);
  expect((await member.get(tasks)).body.items).toEqual([]);
});

it('günlüğü sayfalar, düzenlemeyi yazara bırakır ve arşivi salt okunur tutar', async () => {
  const event = await t.createEvent({ status: 'published' });
  const team = await createTeam(t, event.id);
  const outsider = await createTeam(t, event.id, 1);
  const otherEvent = await t.createEvent({ status: 'published' });
  const otherOrganizer = await staff(otherEvent.id, 'organizer');
  const organizer = await staff(event.id, 'organizer');
  const instructor = await staff(event.id, 'instructor');
  const admin = await t.signIn(await t.createUser({ isAdmin: true }));
  const [author, teammate] = team.members.map(({ client }) => client);
  const logs = teamPath(event.id) + '/devlogs';
  const staffLogs = `${eventPath(event.id)}/teams/${team.teamId}/devlogs`;

  const created = await author!.post(logs, logInput);
  expect(created.status).toBe(201);
  const id = created.body.id as string;
  await t.db
    .update(devlogs)
    .set({ createdAt: new Date('2025-01-01T00:00:00Z') })
    .where(eq(devlogs.id, id));
  const newer = await teammate!.post(logs, { ...logInput, title: 'İkinci deneme' });
  expect(newer.status).toBe(201);
  expect((await author!.get(logs + '?pageSize=1')).body).toMatchObject({
    items: [{ id: newer.body.id, mine: false }],
    total: 2,
    page: 1,
    pageSize: 1,
  });
  expect((await author!.get(logs + '?pageSize=1&page=2')).body).toMatchObject({
    items: [{ id, mine: true, ...logInput }],
    total: 2,
    page: 2,
    pageSize: 1,
  });
  expect((await author!.get(logs + '?pageSize=1&page=3')).body.items).toEqual([]);
  expect((await author!.get(logs + '?pageSize=101')).status).toBe(400);
  expect((await outsider.members[0]!.client.get(logs)).body.total).toBe(0);
  expect((await organizer.client.get(staffLogs)).body.items).toHaveLength(2);
  expect((await admin.get(staffLogs)).body.items).toHaveLength(2);
  expect((await instructor.client.get(staffLogs)).status).toBe(403);
  expect((await otherOrganizer.client.get(staffLogs)).status).toBe(403);
  expect(
    (await otherOrganizer.client.get(`${eventPath(otherEvent.id)}/teams/${team.teamId}/devlogs`)).status,
  ).toBe(404);
  const concealed = await teammate!.patch(`${logs}/${id}`, logInput);
  const missing = await teammate!.patch(`${logs}/${randomUUID()}`, logInput);
  expect(concealed.status).toBe(404);
  expect(errorOf(concealed)).toEqual(errorOf(missing));
  expect((await teammate!.delete(`${logs}/${id}`)).status).toBe(404);
  expect((await organizer.client.delete(`${logs}/${id}`)).status).toBe(403);
  expect((await author!.patch(`${logs}/${id}`, { ...logInput, title: 'İlk deneme tamamlandı' })).status).toBe(
    204,
  );
  expect((await author!.delete(`${logs}/${id}`)).status).toBe(204);

  const tasks = teamPath(event.id) + '/tasks';
  const task = await author!.post(tasks, taskInput);
  expect(task.status).toBe(201);
  await t.db.insert(teamTasks).values(
    Array.from({ length: WORKSPACE_LIMITS.tasks - 1 }, () => ({
      eventId: event.id,
      teamId: team.teamId,
      createdBy: team.members[0]!.user.id,
      ...taskInput,
    })),
  );
  expect((await author!.post(tasks, taskInput)).status).toBe(409);

  await t.db
    .update(teams)
    .set({ repositoryUrl: 'https://github.com/ornek/oyun' })
    .where(eq(teams.id, team.teamId));
  const summary = await organizer.client.get(eventPath(event.id) + '/jam/submissions');
  expect(summary.body.teams).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        teamId: team.teamId,
        repositoryUrl: 'https://github.com/ornek/oyun',
        tasks: { done: 0, total: WORKSPACE_LIMITS.tasks },
        latestDevlogAt: expect.any(String),
        openTickets: 0,
        state: 'waiting',
      }),
    ]),
  );
  const tickets = teamPath(event.id) + '/support-tickets';
  const ticket = await author!.post(tickets, ticketInput);
  expect(ticket.status).toBe(201);
  await t.db.update(events).set({ status: 'archived' }).where(eq(events.id, event.id));
  expect((await author!.get(logs)).status).toBe(200);
  expect((await organizer.client.get(staffLogs)).status).toBe(200);
  expect((await author!.get(tasks)).status).toBe(200);
  expect((await author!.get(tickets)).status).toBe(200);
  for (const response of [
    await author!.post(logs, logInput),
    await author!.post(tasks, taskInput),
    await author!.delete(`${tickets}/${ticket.body.id}`),
    await organizer.client.post(`${eventPath(event.id)}/support-tickets/${ticket.body.id}/claim`),
  ])
    expect([response.status, response.body.error.code]).toEqual([409, 'INVALID_STATE']);
});

it('destek taleplerinin üstlenme yarışını, devri, cevabı ve bildirim alıcılarını denetler', async () => {
  const event = await t.createEvent({ status: 'published' });
  const otherEvent = await t.createEvent({ status: 'published' });
  const team = await createTeam(t, event.id);
  const outsider = await createTeam(t, event.id, 1);
  const instructor = await staff(event.id, 'instructor');
  const assistant = await staff(event.id, 'assistant');
  const organizer = await staff(event.id, 'organizer');
  const jury = await staff(event.id, 'jury');
  const otherOrganizer = await staff(otherEvent.id, 'organizer');
  const admin = await t.createUser({ isAdmin: true });
  const adminClient = await t.signIn(admin);
  await t.grant(organizer.id, event.id, 'assistant');
  const [author, teammate] = team.members.map(({ client }) => client);
  const own = teamPath(event.id) + '/support-tickets';
  const all = eventPath(event.id) + '/support-tickets';
  const created = await author!.post(own, ticketInput);
  expect(created.status).toBe(201);
  const id = created.body.id as string;
  const path = `${all}/${id}`;

  expect((await teammate!.get(own)).body).toEqual([
    expect.objectContaining({ id, ...ticketInput, status: 'open' }),
  ]);
  expect((await outsider.members[0]!.client.get(own)).body).toEqual([]);
  expect((await jury.client.get(all)).status).toBe(403);
  expect((await otherOrganizer.client.get(all)).status).toBe(403);
  expect((await author!.get(all)).status).toBe(403);
  expect((await teammate!.delete(`${own}/${id}`)).status).toBe(404);
  expect((await outsider.members[0]!.client.delete(`${own}/${id}`)).status).toBe(404);
  const foreign = eventPath(otherEvent.id) + '/support-tickets';
  const missing = await otherOrganizer.client.post(`${foreign}/${randomUUID()}/claim`);
  const concealed = await otherOrganizer.client.post(`${foreign}/${id}/claim`);
  expect(concealed.status).toBe(404);
  expect(errorOf(concealed)).toEqual(errorOf(missing));

  const opened = await t.db.select().from(notifications).where(eq(notifications.eventId, event.id));
  // Bildirim bütün etkin yöneticilere gider; aynı veritabanında önceki testlerin yöneticileri de vardır.
  const admins = await t.db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.isAdmin, true), eq(users.status, 'active')));
  expect(admins.map((row) => row.id)).toContain(admin.id);
  expect(opened.map((row) => row.userId).sort()).toEqual(
    [instructor.id, assistant.id, organizer.id, ...admins.map((row) => row.id)].sort(),
  );
  expect(opened.every((row) => row.dedupeKey === `support-opened:${id}`)).toBe(true);
  const feed = eventPath(event.id) + '/announcements';
  expect((await assistant.client.get(feed)).body.personal).toEqual([
    expect.objectContaining({ title: 'Yeni destek talebi', link: `/panel/${event.id}/destek#talep-${id}` }),
  ]);

  const clients = [instructor.client, assistant.client];
  const contenders = [instructor.id, assistant.id];
  const claims = await t.db.transaction(async (tx) => {
    await tx.execute(sql`select 1 from ${events} where ${events.id} = ${event.id} for no key update`);
    const pending = clients.map((client) => client.post(path + '/claim'));
    await waitForBlockedQueries(t.db, 2);
    return { pending };
  });
  const responses = await Promise.all(claims.pending);
  const winner = responses.findIndex((response) => response.status === 204);
  expect(responses.map((response) => response.status).sort()).toEqual([204, 409]);
  const loser = 1 - winner;
  expect(responses[loser]!.body.error.message).toContain('üstlenen kişi değişti');
  expect(
    (await clients[loser]!.post(path + '/claim', { expectedAssigneeId: contenders[winner] })).status,
  ).toBe(409);
  expect((await organizer.client.post(path + '/claim')).status).toBe(409);
  expect(
    (await organizer.client.post(path + '/claim', { expectedAssigneeId: contenders[winner] })).status,
  ).toBe(204);
  expect((await clients[winner]!.post(path + '/resolve', { resolution: 'Yanlış görevli' })).status).toBe(409);
  expect((await adminClient.post(path + '/claim', { expectedAssigneeId: organizer.id })).status).toBe(204);
  const resolution = 'Salon saat 14.00’te açılıyor.';
  expect((await adminClient.post(path + '/resolve', { resolution })).status).toBe(204);
  expect((await adminClient.post(path + '/resolve', { resolution })).status).toBe(409);
  expect((await teammate!.get(own)).body).toEqual([
    expect.objectContaining({ id, status: 'resolved', resolution }),
  ]);
  expect((await author!.delete(`${own}/${id}`)).status).toBe(409);

  const resolvedNotice = await t.db
    .select()
    .from(notifications)
    .where(eq(notifications.dedupeKey, `support-resolved:${id}`));
  expect(resolvedNotice).toEqual([expect.objectContaining({ userId: team.members[0]!.user.id })]);
  expect((await author!.get(feed)).body.personal).toEqual([
    expect.objectContaining({
      title: 'Destek talebin çözüldü',
      link: `/panel/${event.id}/takimim/destek#talep-${id}`,
    }),
  ]);
  expect((await teammate!.get(feed)).body.personal).toEqual([]);
  expect(await t.db.select().from(emailDeliveries).where(eq(emailDeliveries.eventId, event.id))).toEqual([]);

  const withdrawn = await author!.post(own, ticketInput);
  expect(withdrawn.status).toBe(201);
  expect((await instructor.client.post(`${all}/${withdrawn.body.id}/claim`)).status).toBe(204);
  expect((await author!.delete(`${own}/${withdrawn.body.id}`)).status).toBe(204);
  expect((await assistant.client.get(all)).body).toEqual([
    expect.objectContaining({ id, status: 'resolved' }),
  ]);
  expect((await assistant.client.get(feed)).body.personal).toHaveLength(1);
});
