import { and, asc, eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { databaseNow } from '../src/common/time.js';
import {
  auditLogs,
  creativeInputs,
  creativeInputTypes,
  events,
  eventSettings,
} from '../src/db/schema/index.js';
import { createTestApp, type TestApp, waitForBlockedQueries } from './support/app.js';
import { addParticipant, type Person, seedRoster } from './support/roster.js';

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());

type Seed = Awaited<ReturnType<typeof seedRoster>>;
interface InputType {
  id: string;
  kind: 'concept' | 'color' | 'sentence';
  label: string;
  count: number;
  maxLength: number;
  values: { slot: number; value: string }[];
}

const base = (eventId: string) => `/api/events/${eventId}`;
const clientOf = (person: Person) => t.signIn({ email: person.email });
const typesOf = (eventId: string) =>
  t.db
    .select()
    .from(creativeInputTypes)
    .where(eq(creativeInputTypes.eventId, eventId))
    .orderBy(asc(creativeInputTypes.position));

/** Varsayılan türlerle (2 kavram, 2 renk, 1 cümle) başlayan etkinlik. */
async function withTypes(options: Parameters<typeof seedRoster>[1] = { programmers: 4, designers: 2 }) {
  const s = await seedRoster(t, options);
  expect((await s.org.post(`${base(s.eventId)}/creative-inputs/types/defaults`)).status).toBe(204);
  return s;
}

const myInputs = async (client: Awaited<ReturnType<typeof clientOf>>, eventId: string) =>
  client.get(`${base(eventId)}/my/creative-inputs`);

/** Katılımcının kutularını `tag` ile doldurur: 2 kavram, 2 renk, 1 cümle. */
async function fill(client: Awaited<ReturnType<typeof clientOf>>, eventId: string, tag: string) {
  const mine = await myInputs(client, eventId);
  const types: InputType[] = mine.body.types;
  const entries = types.flatMap((type) =>
    Array.from({ length: type.count }, (_, index) => ({
      typeId: type.id,
      slot: index + 1,
      value:
        type.kind === 'color'
          ? index === 0
            ? '#112233'
            : '#aabbcc'
          : `${type.kind === 'concept' ? 'kavram' : 'cümle'}-${tag}-${index + 1}`,
    })),
  );
  const saved = await client.put(`${base(eventId)}/my/creative-inputs`, { entries });
  expect(saved.status).toBe(200);
  return saved;
}

describe('girdi türleri', () => {
  it('yeni etkinlik 2 kavram, 2 renk, 1 cümle ile açılır; türü olmayan etkinliğe varsayılanlar eklenir', async () => {
    const admin = await t.signIn(await t.createUser({ isAdmin: true }));
    const created = await admin.post('/api/events', {
      name: 'Girdili Etkinlik',
      slug: `girdili-${randomUUID()}`,
      year: 2030,
    });
    expect(created.status).toBe(201);
    expect((await typesOf(created.body.id)).map((type) => [type.kind, type.count, type.maxLength])).toEqual([
      ['concept', 2, 40],
      ['color', 2, 7],
      ['sentence', 1, 200],
    ]);

    // Elle açılmış (türsüz) etkinlikte organizatör varsayılanları ekleyebilir; ikinci kez eklenemez.
    const s = await seedRoster(t, { programmers: 0, designers: 0 });
    expect((await s.org.get(`${base(s.eventId)}/creative-inputs`)).body.types).toEqual([]);
    expect((await s.org.post(`${base(s.eventId)}/creative-inputs/types/defaults`)).status).toBe(204);
    expect((await typesOf(s.eventId)).map((type) => [type.kind, type.count])).toEqual([
      ['concept', 2],
      ['color', 2],
      ['sentence', 1],
    ]);
    const again = await s.org.post(`${base(s.eventId)}/creative-inputs/types/defaults`);
    expect([again.status, again.body.error.code]).toEqual([409, 'INVALID_STATE']);
  });

  it('organizatör tür ekler, düzenler, sıralar ve siler; her değişiklik denetim kaydına yazılır', async () => {
    const s = await withTypes({ programmers: 0, designers: 0 });
    const path = `${base(s.eventId)}/creative-inputs`;

    const added = await s.org.post(`${path}/types`, {
      kind: 'concept',
      label: 'Mekanik',
      count: 3,
      maxLength: 30,
    });
    expect(added.status).toBe(201);
    const color = await s.org.post(`${path}/types`, {
      kind: 'color',
      label: 'Vurgu rengi',
      count: 1,
      maxLength: 99,
    });
    const [mechanic, accent] = await Promise.all([
      t.db.select().from(creativeInputTypes).where(eq(creativeInputTypes.id, added.body.id)),
      t.db.select().from(creativeInputTypes).where(eq(creativeInputTypes.id, color.body.id)),
    ]);
    expect(mechanic[0]).toMatchObject({
      kind: 'concept',
      label: 'Mekanik',
      count: 3,
      maxLength: 30,
      position: 3,
    });
    expect(accent[0]).toMatchObject({ kind: 'color', maxLength: 7, position: 4 }); // renk her zaman 7 karakter

    expect(
      (await s.org.patch(`${path}/types/${added.body.id}`, { label: 'Oyun mekaniği', count: 2 })).status,
    ).toBe(204);
    expect(
      (await t.db.select().from(creativeInputTypes).where(eq(creativeInputTypes.id, added.body.id)))[0],
    ).toMatchObject({ label: 'Oyun mekaniği', count: 2 });

    // Sıralama: bütün türler yeni sırasıyla; eksik ya da başka etkinliğin kimliği reddedilir.
    const ids = (await typesOf(s.eventId)).map((type) => type.id);
    const reversed = [...ids].reverse();
    expect((await s.org.put(`${path}/types/order`, { ids: reversed })).status).toBe(204);
    expect((await typesOf(s.eventId)).map((type) => type.id)).toEqual(reversed);
    for (const bad of [reversed.slice(1), [...reversed.slice(1), randomUUID()], [...reversed, reversed[0]]]) {
      const response = await s.org.put(`${path}/types/order`, { ids: bad });
      expect(response.status).toBeGreaterThanOrEqual(400);
    }
    expect((await typesOf(s.eventId)).map((type) => type.id)).toEqual(reversed);

    expect((await s.org.delete(`${path}/types/${accent[0]!.id}`)).status).toBe(204);
    expect((await typesOf(s.eventId)).map((type) => type.id)).not.toContain(accent[0]!.id);
    expect((await s.org.delete(`${path}/types/${randomUUID()}`)).status).toBe(404);

    const actions = (await t.db.select().from(auditLogs).where(eq(auditLogs.eventId, s.eventId))).map(
      (log) => log.action,
    );
    expect(actions).toEqual(
      expect.arrayContaining([
        'creative_input_type.defaults_added',
        'creative_input_type.created',
        'creative_input_type.updated',
        'creative_input_type.reordered',
        'creative_input_type.deleted',
      ]),
    );
  });

  it('geçersiz tür bilgisi reddedilir', async () => {
    const s = await withTypes({ programmers: 0, designers: 0 });
    const path = `${base(s.eventId)}/creative-inputs/types`;
    for (const body of [
      { kind: 'concept', label: 'Kavram', count: 0 },
      { kind: 'concept', label: 'Kavram', count: 11 },
      { kind: 'sayi', label: 'Kavram', count: 1 },
      { kind: 'concept', label: 'K', count: 1 },
      { kind: 'concept', label: 'Kavram', count: 1, maxLength: 0 },
      { kind: 'concept', label: 'Kavram', count: 1, maxLength: 501 },
      {},
    ]) {
      const response = await s.org.post(path, body);
      expect([response.status, response.body.error.code], JSON.stringify(body)).toEqual([
        400,
        'VALIDATION_FAILED',
      ]);
    }
    expect(await typesOf(s.eventId)).toHaveLength(3);
    // Bir etkinliğe en çok 20 tür.
    for (let index = 3; index < 20; index++) {
      expect((await s.org.post(path, { kind: 'concept', label: `Tür ${index}`, count: 1 })).status).toBe(201);
    }
    const tooMany = await s.org.post(path, { kind: 'concept', label: 'Yirmi bir', count: 1 });
    expect([tooMany.status, tooMany.body.error.code]).toEqual([409, 'INVALID_STATE']);
  });

  it('girdi girilmişse tür silinemez, sayısı ve uzunluğu azaltılamaz; büyütmek ve adı değiştirmek serbest', async () => {
    const s = await withTypes();
    const client = await clientOf(s.people[0]!);
    await fill(client, s.eventId, 'a');
    const [concept, color, sentence] = await typesOf(s.eventId);
    const path = `${base(s.eventId)}/creative-inputs/types`;

    const refused = [
      await s.org.delete(`${path}/${concept!.id}`),
      await s.org.patch(`${path}/${concept!.id}`, { count: 1 }),
      await s.org.patch(`${path}/${concept!.id}`, { maxLength: 10 }),
      await s.org.patch(`${path}/${sentence!.id}`, { maxLength: 100 }),
    ];
    for (const response of refused) {
      expect([response.status, response.body.error.code]).toEqual([409, 'INVALID_STATE']);
    }
    expect(refused[0]!.body.error.message).toContain('girdi girilmiş; silinemez');
    expect(await typesOf(s.eventId)).toHaveLength(3);
    expect((await typesOf(s.eventId))[0]).toMatchObject({ count: 2, maxLength: 40 });

    expect(
      (await s.org.patch(`${path}/${concept!.id}`, { label: 'Anahtar kavram', count: 3, maxLength: 60 }))
        .status,
    ).toBe(204);
    expect((await typesOf(s.eventId))[0]).toMatchObject({ label: 'Anahtar kavram', count: 3, maxLength: 60 });
    // Rengin uzunluğu ayarlanamaz: değişiklik sessizce yok sayılır, 7 kalır.
    expect((await s.org.patch(`${path}/${color!.id}`, { maxLength: 50 })).status).toBe(204);
    expect((await typesOf(s.eventId))[1]!.maxLength).toBe(7);
    // Henüz girdi girilmemiş yeni tür serbestçe silinir.
    const fresh = await s.org.post(path, { kind: 'sentence', label: 'Slogan', count: 1 });
    expect((await s.org.delete(`${path}/${fresh.body.id}`)).status).toBe(204);
  });

  it('organizatör olmayanlar türleri yönetemez ve eksikler listesini göremez', async () => {
    const s = await withTypes();
    const member = await clientOf(s.people[0]!);
    const [concept] = await typesOf(s.eventId);
    const path = `${base(s.eventId)}/creative-inputs`;
    for (const [method, target, body] of [
      ['GET', path, undefined],
      ['POST', `${path}/types`, { kind: 'concept', label: 'Gizli', count: 1 }],
      ['POST', `${path}/types/defaults`, {}],
      ['PUT', `${path}/types/order`, { ids: [] }],
      ['PATCH', `${path}/types/${concept!.id}`, { label: 'Değişti' }],
      ['DELETE', `${path}/types/${concept!.id}`, {}],
    ] as const) {
      expect((await member.request(method, target, body)).status, `${method} ${target}`).toBe(403);
    }
    expect(await typesOf(s.eventId)).toHaveLength(3);
  });
});

describe('girdi girme', () => {
  it('katılımcı girdilerini girer ve değiştirir; renk büyük harfe çevrilir, boş kutu temizler', async () => {
    const s = await withTypes();
    const client = await clientOf(s.people[0]!);
    const saved = await fill(client, s.eventId, 'ece');
    const concept: InputType = saved.body.types.find((type: InputType) => type.kind === 'concept');
    const color: InputType = saved.body.types.find((type: InputType) => type.kind === 'color');
    expect(saved.body.open).toBe(true);
    expect(concept.values.map((value) => value.value)).toEqual(['kavram-ece-1', 'kavram-ece-2']);
    expect(color.values.map((value) => value.value)).toEqual(['#112233', '#AABBCC']);

    const changed = await client.put(`${base(s.eventId)}/my/creative-inputs`, {
      entries: [
        { typeId: concept.id, slot: 1, value: '  yeni kavram  ' },
        { typeId: concept.id, slot: 2, value: '   ' },
      ],
    });
    expect(changed.status).toBe(200);
    const after: InputType = changed.body.types.find((type: InputType) => type.id === concept.id);
    expect(after.values.map(({ slot, value }) => [slot, value])).toEqual([[1, 'yeni kavram']]);
    const rows = await t.db.select().from(creativeInputs).where(eq(creativeInputs.typeId, concept.id));
    expect(rows).toHaveLength(1);
    expect(
      (
        await t.db
          .select()
          .from(auditLogs)
          .where(and(eq(auditLogs.eventId, s.eventId), eq(auditLogs.action, 'creative_inputs.saved')))
      ).length,
    ).toBe(2);
  });

  it('hatalı girdi kaydedilmez: kutu anahtarlarıyla hata döner, geçerli olanlar da yazılmaz', async () => {
    const s = await withTypes();
    const client = await clientOf(s.people[0]!);
    const types: InputType[] = (await myInputs(client, s.eventId)).body.types;
    const [concept, color] = [types[0]!, types[1]!];
    const key = (type: InputType, slot: number) => `${type.id}.${slot}`;

    const response = await client.put(`${base(s.eventId)}/my/creative-inputs`, {
      entries: [
        { typeId: concept.id, slot: 1, value: 'geçerli kavram' },
        { typeId: concept.id, slot: 2, value: 'k'.repeat(41) }, // en çok 40
        { typeId: color.id, slot: 1, value: 'kırmızı' }, // #RRGGBB değil
        { typeId: color.id, slot: 2, value: '#12345' },
        { typeId: concept.id, slot: 3, value: 'üçüncü' }, // türde yalnızca 2 kutu var
        { typeId: randomUUID(), slot: 1, value: 'olmayan tür' },
      ],
    });
    expect([response.status, response.body.error.code]).toEqual([400, 'VALIDATION_FAILED']);
    const fieldNames = Object.keys(response.body.error.fields);
    expect(fieldNames).toHaveLength(5); // dördü bilinen kutular, biri olmayan türün kutusu
    expect(fieldNames).toEqual(
      expect.arrayContaining([key(concept, 2), key(color, 1), key(color, 2), key(concept, 3)]),
    );
    expect(response.body.error.fields[key(concept, 1)]).toBeUndefined();
    expect(
      await t.db.select().from(creativeInputs).where(eq(creativeInputs.eventId, s.eventId)),
    ).toHaveLength(0);

    // Aynı kutuyu iki kez göndermek de hatadır; boş istek de.
    const twice = await client.put(`${base(s.eventId)}/my/creative-inputs`, {
      entries: [
        { typeId: concept.id, slot: 1, value: 'bir' },
        { typeId: concept.id, slot: 1, value: 'iki' },
      ],
    });
    expect([twice.status, twice.body.error.code]).toEqual([400, 'VALIDATION_FAILED']);
    expect((await client.put(`${base(s.eventId)}/my/creative-inputs`, { entries: [] })).status).toBe(400);
    expect(
      await t.db.select().from(creativeInputs).where(eq(creativeInputs.eventId, s.eventId)),
    ).toHaveLength(0);
  });

  it('organizatör eksik girdisi olanları ve girilen değerleri görür', async () => {
    const s = await withTypes();
    const [complete, partial] = [await clientOf(s.people[0]!), await clientOf(s.people[1]!)];
    await fill(complete, s.eventId, 'tam');
    const concept: InputType = (await myInputs(partial, s.eventId)).body.types[0];
    await partial.put(`${base(s.eventId)}/my/creative-inputs`, {
      entries: [{ typeId: concept.id, slot: 1, value: 'tek kavram' }],
    });

    const view = (await s.org.get(`${base(s.eventId)}/creative-inputs`)).body;
    expect(view.types.map((type: { kind: string; entered: number }) => [type.kind, type.entered])).toEqual([
      ['concept', 3],
      ['color', 2],
      ['sentence', 1],
    ]);
    expect(view.participants).toHaveLength(6);
    expect(view.incomplete).toBe(5);
    const byId = new Map<
      string,
      {
        complete: boolean;
        filled: number;
        required: number;
        missing: { label: string; missing: number }[];
        values: unknown[];
      }
    >(view.participants.map((person: { participantId: string }) => [person.participantId, person]));
    expect(byId.get(s.people[0]!.participantId)).toMatchObject({
      complete: true,
      filled: 5,
      required: 5,
      missing: [],
    });
    expect(byId.get(s.people[1]!.participantId)).toMatchObject({
      complete: false,
      filled: 1,
      missing: [
        { label: 'Kavram', missing: 1 },
        { label: 'Renk', missing: 2 },
        { label: 'Cümle', missing: 1 },
      ],
    });
    expect(byId.get(s.people[2]!.participantId)).toMatchObject({ complete: false, filled: 0 });
    expect(byId.get(s.people[0]!.participantId)!.values).toHaveLength(5);
  });

  it('son tarihten sonra düzenleme reddedilir; tarihten önce ve tarih yokken serbesttir', async () => {
    const s = await withTypes();
    const client = await clientOf(s.people[0]!);
    const concept: InputType = (await myInputs(client, s.eventId)).body.types[0];
    const entry = (value: string) => ({ entries: [{ typeId: concept.id, slot: 1, value }] });
    const path = `${base(s.eventId)}/my/creative-inputs`;
    const setDeadline = (deadline: Date | null) =>
      t.db
        .update(eventSettings)
        .set({ creativeInputDeadline: deadline })
        .where(eq(eventSettings.eventId, s.eventId));

    await setDeadline(new Date(Date.now() + 3_600_000));
    expect((await client.put(path, entry('süre içinde'))).status).toBe(200);

    await setDeadline(new Date(Date.now() - 1000));
    const late = await client.put(path, entry('süre bitti'));
    expect([late.status, late.body.error.code]).toEqual([409, 'DEADLINE_PASSED']);
    const mine = await myInputs(client, s.eventId);
    expect(mine.body.open).toBe(false);
    expect(mine.body.types[0].values).toMatchObject([{ slot: 1, value: 'süre içinde' }]);
    const clear = await client.put(path, entry('')); // silmek de düzenlemedir
    expect([clear.status, clear.body.error.code]).toEqual([409, 'DEADLINE_PASSED']);

    await setDeadline(null);
    expect((await client.put(path, entry('tarih yok'))).status).toBe(200);
  });

  it('kilitte bekleyen istek, beklerken geçen son tarihi aşıp yazamaz (saat kilitten sonra okunur)', async () => {
    const s = await withTypes();
    const client = await clientOf(s.people[0]!);
    const concept: InputType = (await myInputs(client, s.eventId)).body.types[0];
    await t.db
      .update(eventSettings)
      .set({ creativeInputDeadline: new Date((await databaseNow(t.db)).getTime() + 1500) })
      .where(eq(eventSettings.eventId, s.eventId));

    const { pending } = await t.db.transaction(async (tx) => {
      await tx.select().from(events).where(eq(events.id, s.eventId)).for('no key update');
      const request = client.put(`${base(s.eventId)}/my/creative-inputs`, {
        entries: [{ typeId: concept.id, slot: 1, value: 'geç kaldım' }],
      });
      await waitForBlockedQueries(t.db, 1);
      await sleep(2000); // istek kilitte beklerken son tarih geçer
      return { pending: request };
    });
    const response = await pending;
    expect([response.status, response.body.error.code]).toEqual([409, 'DEADLINE_PASSED']);
    expect(
      await t.db.select().from(creativeInputs).where(eq(creativeInputs.eventId, s.eventId)),
    ).toHaveLength(0);
  });

  it('aktif katılımcı olmayanlar girdi göremez ve giremez', async () => {
    const s = await withTypes();
    const leaver = s.people[0]!;
    const leaverClient = await clientOf(leaver);
    const concept: InputType = (await myInputs(leaverClient, s.eventId)).body.types[0];
    expect(
      (await leaverClient.post(`${base(s.eventId)}/participation/leave`, { reason: 'Vazgeçti' })).status,
    ).toBe(200);
    expect((await myInputs(leaverClient, s.eventId)).status).toBe(403);
    const response = await leaverClient.put(`${base(s.eventId)}/my/creative-inputs`, {
      entries: [{ typeId: concept.id, slot: 1, value: 'ayrıldım ama yazıyorum' }],
    });
    expect(response.status).toBe(403);

    const instructor = await t.createUser();
    await t.grant(instructor.id, s.eventId, 'instructor');
    const instructorClient = await t.signIn(instructor);
    expect((await myInputs(instructorClient, s.eventId)).status).toBe(403);
    expect(
      await t.db.select().from(creativeInputs).where(eq(creativeInputs.eventId, s.eventId)),
    ).toHaveLength(0);
  });
});

describe('gizlilik: girdiler kimlere görünür', () => {
  /** 4 programcı + 2 tasarımcı herkes kendi etiketiyle girdi girmiş; iki takım kurulmuş. */
  async function approvedWithInputs() {
    const s = await withTypes();
    const clients = new Map<string, Awaited<ReturnType<typeof clientOf>>>();
    for (const person of s.people) {
      const client = await clientOf(person);
      clients.set(person.participantId, client);
      await fill(client, s.eventId, person.fullName.replace(' ', '_'));
    }
    return { s, clients };
  }

  const tagOf = (person: Person) => person.fullName.replace(' ', '_');
  const teamsPath = (s: Seed) => `${base(s.eventId)}/teams`;
  const approve = async (s: Seed) => {
    const created = await s.org.post(`${teamsPath(s)}/generations`, {});
    expect((await s.org.post(`${teamsPath(s)}/generations/${created.body.id}/approve`)).status).toBe(200);
    return (await s.org.get(teamsPath(s))).body.teams as {
      id: string;
      name: string;
      members: { participantId: string }[];
    }[];
  };

  it('takımlar onaylanana kadar katılımcı yalnızca kendi girdilerini görür', async () => {
    const { s, clients } = await approvedWithInputs();
    const [a, b] = [s.people[0]!, s.people[1]!];
    const view = await myInputs(clients.get(a.participantId)!, s.eventId);
    const text = JSON.stringify(view.body);
    expect(text).toContain(tagOf(a));
    for (const other of s.people.filter((person) => person !== a)) expect(text).not.toContain(tagOf(other));
    // Takım alanı henüz yok: başkasının girdisine bu yoldan da ulaşılamaz.
    const team = await clients.get(b.participantId)!.get(`${base(s.eventId)}/my/team`);
    expect(team.status).toBe(404);
    expect(JSON.stringify(team.body)).not.toContain(tagOf(a));
  });

  it('onaydan sonra yalnızca kendi aktif takımının üyelerinin girdileri görünür', async () => {
    const { s, clients } = await approvedWithInputs();
    const teams = await approve(s);
    const teamOf = (person: Person) =>
      teams.find((team) => team.members.some((m) => m.participantId === person.participantId))!;
    const teamIds = new Map(s.people.map((person) => [person.participantId, teamOf(person).id]));

    for (const person of s.people) {
      const workspace = await clients.get(person.participantId)!.get(`${base(s.eventId)}/my/team`);
      expect(workspace.status).toBe(200);
      const text = JSON.stringify(workspace.body.inputs);
      for (const other of s.people) {
        const sameTeam = teamIds.get(other.participantId) === teamIds.get(person.participantId);
        expect(text.includes(tagOf(other)), `${person.fullName} → ${other.fullName}`).toBe(sameTeam);
      }
      // Kendi girdi ekranında yine yalnızca kendisi vardır.
      const mine = JSON.stringify((await myInputs(clients.get(person.participantId)!, s.eventId)).body);
      for (const other of s.people.filter((candidate) => candidate !== person)) {
        expect(mine).not.toContain(tagOf(other));
      }
    }

    // Takımsız kalan katılımcı (yeni gelen) yalnızca kendini görür; takım alanına giremez.
    const newcomer = await addParticipant(t, s.eventId, 'designer', 'Yeni Gelen');
    const newcomerClient = await clientOf(newcomer);
    await fill(newcomerClient, s.eventId, 'yeni');
    expect((await newcomerClient.get(`${base(s.eventId)}/my/team`)).status).toBe(404);
    expect(JSON.stringify((await myInputs(newcomerClient, s.eventId)).body)).not.toContain(
      tagOf(s.people[0]!),
    );

    // Organizatör hepsini görür.
    const overview = (await s.org.get(`${base(s.eventId)}/creative-inputs`)).body;
    const everything = JSON.stringify(overview.participants);
    for (const person of s.people) expect(everything).toContain(tagOf(person));
    expect(everything).toContain('yeni');
  });

  it('takım değişince görünürlük de değişir; takımdan ayrılan kişi eski takımın girdilerini artık görmez', async () => {
    const { s, clients } = await approvedWithInputs();
    const teams = await approve(s);
    const [first, second] = teams;
    const mover = s.people.find((person) =>
      first!.members.some((m) => m.participantId === person.participantId),
    )!;
    const stayer = s.people.find(
      (person) => person !== mover && first!.members.some((m) => m.participantId === person.participantId),
    )!;
    const newMate = s.people.find((person) =>
      second!.members.some((m) => m.participantId === person.participantId),
    )!;

    const moved = await s.org.post(`${teamsPath(s)}/members/move`, {
      participantId: mover.participantId,
      toTeamId: second!.id,
      reason: 'Takım dengesi için taşındı',
      acknowledgeRuleBreak: true,
    });
    expect(moved.status).toBe(200);

    const moverView = JSON.stringify(
      (await clients.get(mover.participantId)!.get(`${base(s.eventId)}/my/team`)).body.inputs,
    );
    expect(moverView).toContain(tagOf(newMate));
    expect(moverView).not.toContain(tagOf(stayer));
    const stayerView = JSON.stringify(
      (await clients.get(stayer.participantId)!.get(`${base(s.eventId)}/my/team`)).body.inputs,
    );
    expect(stayerView).not.toContain(tagOf(mover));
    const mateView = JSON.stringify(
      (await clients.get(newMate.participantId)!.get(`${base(s.eventId)}/my/team`)).body.inputs,
    );
    expect(mateView).toContain(tagOf(mover));
  });
});
