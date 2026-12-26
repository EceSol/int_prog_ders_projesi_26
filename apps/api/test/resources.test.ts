import { and, eq, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, it } from 'vitest';
import {
  auditLogs,
  earningAdjustments,
  earnings,
  events,
  trainings,
  trainingStaff,
} from '../src/db/schema/index.js';
import { FilesProcessor } from '../src/modules/files/files.processor.js';
import { createTestApp, type TestApp, waitForBlockedQueries } from './support/app.js';
import { createTeam } from './support/jam.js';
import { PNG } from './support/roster.js';

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());

async function setup() {
  const slug = 'kaynaklar-' + randomUUID();
  const event = await t.createEvent({ status: 'published', slug });
  const user = await t.createUser();
  const organizerRole = await t.grant(user.id, event.id, 'organizer');
  const org = await t.signIn(user);
  return { event, slug, user, organizerRole, org, base: '/api/events/' + event.id };
}

const inventory = { name: 'Çizim tableti', kind: 'equipment', quantity: 2, note: '' };
const item = {
  kind: 'expense',
  description: 'Atölye salonu',
  plannedKurus: 40_000,
  actualKurus: 35_000,
  date: '2026-06-10',
};

it('bütçe ve yönetim yalnızca organizatör ile yöneticiye açık, öğün takvimi etkinliğin üyelerine açık', async () => {
  const { event, org, base } = await setup();
  const { org: other } = await setup();
  const team = await createTeam(t, event.id, 1);
  const participant = team.members[0]!.client;
  const instructor = await t.createUser();
  await t.grant(instructor.id, event.id, 'instructor');
  const staff = await t.signIn(instructor);
  const admin = await t.signIn(await t.createUser({ isAdmin: true }));
  for (const client of [other, participant, staff]) {
    for (const suffix of ['/budget', '/budget.csv', '/resources', '/organizer-tasks']) {
      expect((await client.get(base + suffix)).status).toBe(403);
    }
    expect((await client.post(base + '/resources', inventory)).status).toBe(403);
  }
  expect((await t.client().get(base + '/budget')).status).toBe(401);
  expect((await admin.get(base + '/budget')).status).toBe(200);
  expect((await admin.get(base + '/my/team/resources')).status).toBe(404);
  const date = '2026-06-10T12:00:00+03:00';
  const meal = await org.post(base + '/meals', {
    name: 'Öğle yemeği',
    startsAt: date,
    headcount: 8,
    menu: 'Çorba ve pilav',
    note: 'Salon görevlisi karşılayacak',
  });
  expect(meal.status).toBe(201);
  for (const client of [participant, staff]) {
    expect((await client.get(base + '/meals')).body).toEqual([
      {
        id: meal.body.id,
        name: 'Öğle yemeği',
        startsAt: '2026-06-10T09:00:00.000Z',
        menu: 'Çorba ve pilav',
      },
    ]);
  }
  expect((await org.get(base + '/resources')).body.suggestedHeadcount).toBe(1);
  expect((await other.get(base + '/meals')).status).toBe(403);
});

it('bütçe toplamları hakediş düzeltmesini ve nakdi sponsor tutarını tek kez sayar', async () => {
  const { event, org, user, base } = await setup();
  const instructor = await t.createUser();
  await t.grant(instructor.id, event.id, 'instructor');
  const start = new Date('2026-06-10T10:00:00Z');
  const end = new Date('2026-06-10T11:00:00Z');
  const [training] = await t.db
    .insert(trainings)
    .values({
      eventId: event.id,
      title: 'Motor atölyesi',
      startsAt: start,
      endsAt: end,
      status: 'completed',
    })
    .returning();
  const [staff] = await t.db
    .insert(trainingStaff)
    .values({
      eventId: event.id,
      trainingId: training!.id,
      userId: instructor.id,
      role: 'instructor',
    })
    .returning();
  const [earning] = await t.db
    .insert(earnings)
    .values({
      eventId: event.id,
      trainingStaffId: staff!.id,
      userId: instructor.id,
      plannedMinutes: 60,
      hourlyRateKurus: 20_000,
      approvedMinutes: 60,
      amountKurus: 20_000,
      approvedBy: user.id,
      approvedAt: end,
      status: 'paid',
      paidAt: end,
    })
    .returning();
  await t.db.insert(earningAdjustments).values({
    eventId: event.id,
    earningId: earning!.id,
    previousMinutes: 60,
    newMinutes: 90,
    deltaKurus: 10_000,
    reason: 'Ek yarım saat',
    createdBy: user.id,
  });
  const cash = await org.post(base + '/sponsors', {
    name: 'Mavi Atölye',
    supportKind: 'cash',
    amountKurus: 100_000,
  });
  expect(cash.status).toBe(201);
  expect(
    (await org.post(base + '/sponsors', { name: 'Kum Atölye', supportKind: 'in_kind', amountKurus: 80_000 }))
      .status,
  ).toBe(201);
  const category = await org.post(base + '/budget/categories', { name: 'Mekân' });
  expect(category.status).toBe(201);
  expect((await org.post(base + '/budget/items', { ...item, categoryId: category.body.id })).status).toBe(
    201,
  );
  const budget = (await org.get(base + '/budget')).body;
  const ledger = (await org.get(base + '/earnings')).body;
  expect(ledger.totalKurus).toBe(30_000);
  expect(budget.items).toHaveLength(3);
  expect(budget.items).toContainEqual(
    expect.objectContaining({
      source: 'earnings',
      plannedKurus: ledger.totalKurus,
      actualKurus: 30_000,
    }),
  );
  expect(budget.totals).toEqual({
    plannedIncomeKurus: 100_000,
    actualIncomeKurus: 100_000,
    plannedExpenseKurus: 70_000,
    actualExpenseKurus: 65_000,
    plannedBalanceKurus: 30_000,
    actualBalanceKurus: 35_000,
  });
  expect((await org.get(base + '/reports')).body.budget.totals).toEqual(budget.totals);
  expect((await org.patch(base + '/sponsors/' + cash.body.id, { amountKurus: 115_000 })).status).toBe(204);
  expect((await org.get(base + '/budget')).body.totals.actualIncomeKurus).toBe(115_000);
});

it('kategoriler etkinliğe özeldir, kullanımdayken silinemez ve bütçe değişiklikleri denetlenir', async () => {
  const { event, org, base } = await setup();
  const outside = await t.createEvent();
  const admin = await t.signIn(await t.createUser({ isAdmin: true }));
  const created = await org.post(base + '/budget/categories', { name: '=Mekân' });
  expect(created.status).toBe(201);
  const categoryId = created.body.id;
  const outsideBase = '/api/events/' + outside.id + '/budget';
  expect((await admin.post(outsideBase + '/items', { ...item, categoryId })).status).toBe(404);
  expect((await admin.delete(outsideBase + '/categories/' + categoryId)).status).toBe(404);
  const categoryPath = base + '/budget/categories/' + categoryId;
  expect((await org.patch(categoryPath, { name: '+Mekân' })).status).toBe(200);
  const added = await org.post(base + '/budget/items', {
    ...item,
    categoryId,
    description: '@Etkinlik salonu',
  });
  expect(added.status).toBe(201);
  const itemPath = base + '/budget/items/' + added.body.id;
  expect((await org.patch(itemPath, { ...item, categoryId, description: '-Etkinlik salonu' })).status).toBe(
    200,
  );
  expect((await org.delete(categoryPath)).status).toBe(409);

  const csv = await org.get(base + '/budget.csv');
  expect(csv.status).toBe(200);
  expect(csv.headers.get('content-disposition')).toContain('maliyet-raporu.csv');
  expect(csv.bytes.toString('utf8')).toContain(
    `"Gider";"'+Mekân";"'-Etkinlik salonu";"2026-06-10";400,00;350,00`,
  );
  expect((await org.get(base + '/reports.csv')).bytes.toString('utf8')).toContain(
    'Bütçe;;Gerçekleşen gider;350;TL',
  );

  expect((await org.delete(itemPath)).status).toBe(204);
  expect((await org.delete(categoryPath)).status).toBe(204);
  const logs = await t.db
    .select({ action: auditLogs.action })
    .from(auditLogs)
    .where(
      and(
        eq(auditLogs.eventId, event.id),
        sql`${auditLogs.entityType} in ('budget_category', 'budget_item')`,
      ),
    );
  expect(logs.map(({ action }) => action).sort()).toEqual([
    'budget_category.created',
    'budget_category.deleted',
    'budget_category.updated',
    'budget_item.created',
    'budget_item.deleted',
    'budget_item.updated',
  ]);
});

it('eşzamanlı tahsisler kapasiteyi aşamaz, takım yalnız kendi tahsisini okur ve iade yer açar', async () => {
  const { event, org, base } = await setup();
  const two = await Promise.all([t.createUser(), t.createUser()]);
  for (const user of two) await t.grant(user.id, event.id, 'organizer');
  const clients = await Promise.all(two.map((user) => t.signIn(user)));
  const teams = [await createTeam(t, event.id, 1), await createTeam(t, event.id, 1)];
  const added = await org.post(base + '/resources', inventory);
  expect(added.status).toBe(201);
  const resourceId = added.body.id;
  const allocationPath = base + '/resource-allocations';
  const inputs = teams.map(({ teamId }) => ({ teamId, resourceId, quantity: 2 }));
  const { pending } = await t.db.transaction(async (tx) => {
    await tx.execute(sql`select 1 from ${events} where ${events.id} = ${event.id} for no key update`);
    const pending = clients.map((client, index) => client.post(allocationPath, inputs[index]));
    await waitForBlockedQueries(t.db, 2);
    return { pending };
  });
  const responses = await Promise.all(pending);
  expect(responses.map(({ status }) => status).sort()).toEqual([201, 409]);
  const winner = responses.findIndex(({ status }) => status === 201);
  const loser = 1 - winner;
  const id = responses[winner]!.body.id;
  const resourcePath = base + '/resources/' + resourceId;
  expect((await org.patch(resourcePath, { ...inventory, quantity: 1 })).status).toBe(409);
  expect((await org.post(allocationPath, { ...inputs[winner], quantity: 0 })).status).toBe(400);
  const ownPath = base + '/my/team/resources';
  expect((await teams[winner]!.members[0]!.client.get(ownPath)).body).toEqual([
    expect.objectContaining({ id, resourceName: inventory.name, quantity: 2, returnedAt: null }),
  ]);
  expect((await teams[loser]!.members[0]!.client.get(ownPath)).body).toEqual([]);
  expect((await org.post(allocationPath + '/' + id + '/return')).status).toBe(204);
  expect((await org.delete(resourcePath)).status).toBe(409);
  expect((await org.patch(resourcePath, { ...inventory, quantity: 1 })).status).toBe(200);
  expect((await org.post(allocationPath, { ...inputs[loser], quantity: 1 })).status).toBe(201);
});

it('atanan organizatörün rolü kaldırılınca görev atanmamış kalır', async () => {
  const { event, org, base } = await setup();
  const holder = await t.createUser();
  const role = await t.grant(holder.id, event.id, 'organizer');
  const unrelated = await setup();
  const path = base + '/organizer-tasks';
  const task = { title: 'Projeksiyonu aç', dueAt: '2020-03-10T10:00:00Z', status: 'todo' };
  expect((await org.post(path, { ...task, assigneeRoleId: unrelated.organizerRole.id })).status).toBe(404);
  const added = await org.post(path, { ...task, assigneeRoleId: role.id });
  expect(added.status).toBe(201);
  expect((await org.get(path)).body.items[0]).toMatchObject({ assigneeRoleId: role.id, overdue: true });
  expect((await org.delete(base + '/staff/' + role.id, { reason: 'Görevli ekipten ayrıldı' })).status).toBe(
    204,
  );
  await t.grant(holder.id, event.id, 'organizer');
  expect((await org.get(path)).body.items[0]).toMatchObject({
    id: added.body.id,
    assigneeRoleId: null,
    assignee: null,
  });
});

it('sponsor logosu temiz tarama gerektirir ve arşivde görünür, arşiv kaynakları salt okunurdur', async () => {
  const { org, base, slug } = await setup();
  const logos = base + '/files/sponsor-logo';
  const bad = await org.upload(logos, { name: 'belge.pdf', content: Buffer.from('%PDF-1.7') });
  expect(bad.status).toBe(422);
  const uploaded = await org.upload(logos, { name: 'logo.png', content: PNG });
  expect(uploaded.status).toBe(201);
  const logoFileId = uploaded.body.id;
  const logoPath = '/api/public/files/' + logoFileId;
  const sponsor = { name: 'Küçük Atölye', logoFileId, supportKind: 'cash', amountKurus: 5000 };
  expect((await org.post(base + '/sponsors', sponsor)).status).toBe(409);
  expect((await t.client().get(logoPath)).status).toBe(404);
  await t.app.get(FilesProcessor).process({ fileId: logoFileId }, { isLast: false });
  expect((await org.get(logos + '/' + logoFileId)).body.status).toBe('clean');
  const { base: otherBase, org: other } = await setup();
  expect((await other.post(otherBase + '/sponsors', sponsor)).status).toBe(404);
  const added = await org.post(base + '/sponsors', sponsor);
  expect(added.status).toBe(201);
  expect((await org.post(base + '/resources', inventory)).status).toBe(201);
  const publicData = '/api/public/events/' + slug;
  for (const status of ['published', 'archived']) {
    if (status === 'archived')
      expect((await org.post(base + '/archive', { reason: 'Etkinlik tamamlandı' })).status).toBe(204);
    const page = (await t.client().get(publicData)).body;
    expect(page.status).toBe(status);
    expect(page.sponsors).toEqual([{ name: sponsor.name, logoFileId, tier: '', websiteUrl: null }]);
    expect((await t.client().get(logoPath)).bytes.equals(PNG)).toBe(true);
  }
  expect((await org.get(base + '/budget')).body.totals.actualIncomeKurus).toBe(5000);
  expect((await org.get(base + '/resources')).body.inventory).toHaveLength(1);
  expect((await org.post(base + '/budget/categories', { name: 'Arşiv' })).status).toBe(409);
  expect((await org.post(base + '/resources', inventory)).status).toBe(409);
  expect((await org.patch(base + '/sponsors/' + added.body.id, { logoFileId: null })).status).toBe(409);
});
