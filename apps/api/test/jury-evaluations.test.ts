import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  auditLogs,
  criteriaSets,
  eventSettings,
  juryEvaluations,
  juryScores,
} from '../src/db/schema/index.js';
import { createTestApp, type TestApp } from './support/app.js';
import {
  assignAll,
  createGame,
  evaluationIdFor,
  finalizeNewVersion,
  putJurorOnTeam,
  scoreAndSubmit,
  scoresAt,
  setupJury,
} from './support/jury.js';

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());

describe('jüri ataması', () => {
  it('otomatik atama her jüri üyesini her oyuna bağlar; tekrar çalıştırmak yenisini eklemez', async () => {
    const world = await setupJury(t, { jurors: 2, games: 3 });
    const first = await assignAll(world.organizer, world.base);
    expect(first.assigned).toBe(6);
    const second = await world.organizer.client.post(`${world.base}/jury/assignments/auto`);
    expect(second.body).toMatchObject({ assigned: 0, alreadyAssigned: 6, skippedConflicts: 0 });
    const mine = await world.jurors[0]!.client.get(`${world.base}/jury/mine`);
    expect(mine.body.items).toHaveLength(3);
    expect(mine.body.items.every((entry: { status: string }) => entry.status === 'draft')).toBe(true);
  });

  it('tek atama: jüri rolü olmayan kişi, kesin sürümü olmayan oyun ve tekrar eden atama reddedilir', async () => {
    const world = await setupJury(t, { jurors: 1, games: 1 });
    const juror = world.jurors[0]!;
    const game = world.games[0]!;
    const url = `${world.base}/jury/assignments`;

    const stranger = await t.createUser();
    expect((await world.organizer.client.post(url, { gameId: game.id, jurorId: stranger.id })).status).toBe(
      404,
    );

    const unfinished = await createGame(t, world.event.id, { title: 'Yarım', final: false });
    const noFinal = await world.organizer.client.post(url, { gameId: unfinished.id, jurorId: juror.id });
    expect(noFinal.status).toBe(409);

    const scanning = await createGame(t, world.event.id, { title: 'Taranıyor', versionStatus: 'processing' });
    expect((await world.organizer.client.post(url, { gameId: scanning.id, jurorId: juror.id })).status).toBe(
      409,
    );

    expect((await world.organizer.client.post(url, { gameId: game.id, jurorId: juror.id })).status).toBe(201);
    expect((await world.organizer.client.post(url, { gameId: game.id, jurorId: juror.id })).status).toBe(409);
  });

  it('jüri üyesi kendi takımının oyununa atanamaz; otomatik atama o oyunu atlar', async () => {
    const world = await setupJury(t, { jurors: 1, games: 2 });
    const member = await putJurorOnTeam(t, world.event.id, world.games[0]!.teamId);

    const manual = await world.organizer.client.post(`${world.base}/jury/assignments`, {
      gameId: world.games[0]!.id,
      jurorId: member.id,
    });
    expect(manual.status).toBe(409);

    const result = await assignAll(world.organizer, world.base);
    expect(result.skippedConflicts).toBe(1);
    const mine = await member.client.get(`${world.base}/jury/mine`);
    expect(mine.body.items.map((entry: { game: { title: string } }) => entry.game.title)).toEqual(['Oyun B']);
  });

  it('gönderilmemiş atama kaldırılır; gönderilmiş değerlendirme kaldırılamaz', async () => {
    const world = await setupJury(t, { jurors: 1, games: 2 });
    const juror = world.jurors[0]!;
    await assignAll(world.organizer, world.base);
    const submitted = await scoreAndSubmit(juror, world.base, world.set!, 'Oyun A', 0.5);
    const open = await evaluationIdFor(juror, world.base, 'Oyun B');

    expect((await world.organizer.client.delete(`${world.base}/jury/evaluations/${submitted}`)).status).toBe(
      409,
    );
    expect((await world.organizer.client.delete(`${world.base}/jury/evaluations/${open}`)).status).toBe(204);
    expect((await juror.client.get(`${world.base}/jury/mine`)).body.items).toHaveLength(1);
  });

  it('jüri üyesi atama yönetemez, başkalarının ilerlemesini göremez', async () => {
    const world = await setupJury(t, { jurors: 2, games: 1 });
    const juror = world.jurors[0]!.client;
    const game = world.games[0]!;
    expect((await juror.post(`${world.base}/jury/assignments/auto`)).status).toBe(403);
    expect(
      (await juror.post(`${world.base}/jury/assignments`, { gameId: game.id, jurorId: world.jurors[1]!.id }))
        .status,
    ).toBe(403);
    expect((await juror.get(`${world.base}/jury/overview`)).status).toBe(403);
    expect((await juror.get(`${world.base}/jury/ranking`)).status).toBe(403);
  });

  it('organizatör genel bakışı kimin ne kadar puanladığını ve bekleyenleri gösterir', async () => {
    const world = await setupJury(t, { jurors: 2, games: 2 });
    await assignAll(world.organizer, world.base);
    await scoreAndSubmit(world.jurors[0]!, world.base, world.set!, 'Oyun A', 1, 'Harika');
    await createGame(t, world.event.id, { title: 'Henüz yok', final: false });

    const overview = await world.organizer.client.get(`${world.base}/jury/overview`);
    expect(overview.status).toBe(200);
    expect(overview.body.counts).toMatchObject({
      games: 2,
      jurors: 2,
      assigned: 4,
      submitted: 1,
      notReady: 1,
    });
    const gameA = overview.body.games.find((game: { title: string }) => game.title === 'Oyun A');
    expect(gameA).toMatchObject({ assigned: 2, submitted: 1 });
    expect(gameA.waitingOn).toEqual(['Jüri 2']);
    expect(overview.body.notReady.map((game: { title: string }) => game.title)).toEqual(['Henüz yok']);
    // Geri bildirimin metni değil, yalnızca var olduğu görünür.
    expect(JSON.stringify(overview.body)).not.toContain('Harika');
  });
});

describe('kabul testi 14: jüri üyesi yalnızca kendi değerlendirmesini görür ve değiştirir', () => {
  it('başkasının değerlendirmesi okunamaz, değiştirilemez, gönderilemez: bulunamadı döner', async () => {
    const world = await setupJury(t, { jurors: 2, games: 1 });
    await assignAll(world.organizer, world.base);
    const [alice, bob] = world.jurors;
    const aliceId = await evaluationIdFor(alice!, world.base, 'Oyun A');
    const body = { scores: scoresAt(world.set!, 1), feedback: 'Gizli' };

    expect((await bob!.client.get(`${world.base}/jury/mine/${aliceId}`)).status).toBe(404);
    expect((await bob!.client.put(`${world.base}/jury/mine/${aliceId}/scores`, body)).status).toBe(404);
    expect((await bob!.client.post(`${world.base}/jury/mine/${aliceId}/submit`, body)).status).toBe(404);
    const rows = await t.db.select().from(juryScores).where(eq(juryScores.evaluationId, aliceId));
    expect(rows).toEqual([]);
    const [row] = await t.db.select().from(juryEvaluations).where(eq(juryEvaluations.id, aliceId));
    expect(row?.status).toBe('draft');
    expect(row?.feedback).toBe('');
  });

  it('listede yalnızca kendi değerlendirmeleri vardır; başkasının puanı ve geri bildirimi hiçbir cevapta yok', async () => {
    const world = await setupJury(t, { jurors: 2, games: 1 });
    await assignAll(world.organizer, world.base);
    const [alice, bob] = world.jurors;
    await scoreAndSubmit(alice!, world.base, world.set!, 'Oyun A', 1, 'Alice’in gizli notu');

    const list = await bob!.client.get(`${world.base}/jury/mine`);
    expect(list.body.items).toHaveLength(1);
    expect(JSON.stringify(list.body)).not.toContain('gizli');
    const bobId = list.body.items[0].id as string;
    const detail = await bob!.client.get(`${world.base}/jury/mine/${bobId}`);
    expect(detail.status).toBe(200);
    expect(detail.body.status).toBe('draft');
    expect(detail.body.scores).toEqual({});
    expect(detail.body.feedback).toBe('');
    expect(JSON.stringify(detail.body)).not.toContain('gizli');
  });

  it('başka etkinliğin jüri üyesi ve rolsüz kişi değerlendirmeye giremez', async () => {
    const world = await setupJury(t, { jurors: 1, games: 1 });
    await assignAll(world.organizer, world.base);
    const id = await evaluationIdFor(world.jurors[0]!, world.base, 'Oyun A');
    const other = await setupJury(t, { jurors: 1, games: 1 });
    const stranger = await t.signIn(await t.createUser());
    for (const client of [other.jurors[0]!.client, stranger]) {
      expect((await client.get(`${world.base}/jury/mine`)).status).toBe(403);
      expect((await client.get(`${world.base}/jury/mine/${id}`)).status).toBe(403);
    }
  });

  it('taslak kaydedilir: eksik ölçüt olabilir, ama girilen puan aralıkta olmalı', async () => {
    const world = await setupJury(t, { jurors: 1, games: 1 });
    await assignAll(world.organizer, world.base);
    const juror = world.jurors[0]!;
    const id = await evaluationIdFor(juror, world.base, 'Oyun A');
    const [first, second] = world.set!.criteria;

    const draft = await juror.client.put(`${world.base}/jury/mine/${id}/scores`, {
      scores: { [first!.id]: 7 },
      feedback: 'Yarım not',
    });
    expect(draft.status).toBe(204);
    const detail = await juror.client.get(`${world.base}/jury/mine/${id}`);
    expect(detail.body.scores).toEqual({ [first!.id]: 7 });
    expect(detail.body.feedback).toBe('Yarım not');
    expect(detail.body.status).toBe('draft');

    const tooHigh = await juror.client.put(`${world.base}/jury/mine/${id}/scores`, {
      scores: { [first!.id]: 11 },
    });
    expect(tooHigh.status).toBe(400);
    expect(tooHigh.body.error.fields[`scores.${first!.id}`]).toBeDefined();
    const negative = await juror.client.put(`${world.base}/jury/mine/${id}/scores`, {
      scores: { [second!.id]: -1 },
    });
    expect(negative.status).toBe(400);
    const unknown = await juror.client.put(`${world.base}/jury/mine/${id}/scores`, {
      scores: { '00000000-0000-4000-8000-000000000000': 3 },
    });
    expect(unknown.status).toBe(400);
    // Reddedilen istek öncekini bozmaz.
    expect((await juror.client.get(`${world.base}/jury/mine/${id}`)).body.scores).toEqual({ [first!.id]: 7 });
  });

  it('gönderim için bütün ölçütler dolu olmalı; eksikse gönderilmez', async () => {
    const world = await setupJury(t, { jurors: 1, games: 1 });
    await assignAll(world.organizer, world.base);
    const juror = world.jurors[0]!;
    const id = await evaluationIdFor(juror, world.base, 'Oyun A');
    const [first] = world.set!.criteria;
    const response = await juror.client.post(`${world.base}/jury/mine/${id}/submit`, {
      scores: { [first!.id]: 5 },
    });
    expect(response.status).toBe(400);
    expect(Object.keys(response.body.error.fields)).toHaveLength(world.set!.criteria.length - 1);
    const [row] = await t.db.select().from(juryEvaluations).where(eq(juryEvaluations.id, id));
    expect(row?.status).toBe('draft');
  });

  it('gönderilen puan kilitlenir: aynı jüri üyesi bile değiştiremez, yeniden gönderemez', async () => {
    const world = await setupJury(t, { jurors: 1, games: 1 });
    await assignAll(world.organizer, world.base);
    const juror = world.jurors[0]!;
    const id = await scoreAndSubmit(juror, world.base, world.set!, 'Oyun A', 0.5, 'İlk görüş');

    const edit = await juror.client.put(`${world.base}/jury/mine/${id}/scores`, {
      scores: scoresAt(world.set!, 1),
      feedback: 'Fikrim değişti',
    });
    expect(edit.status).toBe(409);
    const again = await juror.client.post(`${world.base}/jury/mine/${id}/submit`, {
      scores: scoresAt(world.set!, 1),
    });
    expect(again.status).toBe(409);

    const detail = await juror.client.get(`${world.base}/jury/mine/${id}`);
    expect(detail.body.status).toBe('submitted');
    expect(detail.body.feedback).toBe('İlk görüş');
    expect(detail.body.scores).toEqual(scoresAt(world.set!, 0.5));
    const [row] = await t.db.select().from(juryEvaluations).where(eq(juryEvaluations.id, id));
    expect(row?.submittedAt).not.toBeNull();
  });

  it('aynı değerlendirmeyi aynı anda iki kez göndermek: biri geçer, öbürü kilitli diye reddedilir', async () => {
    const world = await setupJury(t, { jurors: 1, games: 1 });
    await assignAll(world.organizer, world.base);
    const juror = world.jurors[0]!;
    const id = await evaluationIdFor(juror, world.base, 'Oyun A');
    const responses = await Promise.all(
      [0.2, 0.4, 0.6, 0.8, 1].map((ratio) =>
        juror.client.post(`${world.base}/jury/mine/${id}/submit`, { scores: scoresAt(world.set!, ratio) }),
      ),
    );
    expect(responses.filter((response) => response.status === 204)).toHaveLength(1);
    expect(responses.filter((response) => response.status === 409)).toHaveLength(4);
    const rows = await t.db.select().from(juryScores).where(eq(juryScores.evaluationId, id));
    expect(rows).toHaveLength(world.set!.criteria.length);
  });

  it('gönderim denetim kaydına yazılır; puanlar ve geri bildirim kayda girmez', async () => {
    const world = await setupJury(t, { jurors: 1, games: 1 });
    await assignAll(world.organizer, world.base);
    const id = await scoreAndSubmit(world.jurors[0]!, world.base, world.set!, 'Oyun A', 1, 'Çok özel not');
    const logs = await t.db
      .select()
      .from(auditLogs)
      .where(and(eq(auditLogs.entityId, id), eq(auditLogs.action, 'jury_evaluation.submitted')));
    expect(logs).toHaveLength(1);
    expect(logs[0]?.actorId).toBe(world.jurors[0]!.id);
    expect(JSON.stringify(logs[0])).not.toContain('Çok özel not');
  });

  it('kendi takımının oyununu puanlayamaz (atama sonradan çatışır hale gelse bile)', async () => {
    const world = await setupJury(t, { jurors: 1, games: 1 });
    await assignAll(world.organizer, world.base);
    // Jüri üyesi atamadan sonra bu oyunun takımına katılmış gibi: çatışma gönderim anında yeniden bakılır.
    const member = await putJurorOnTeam(t, world.event.id, world.games[0]!.teamId);
    const [row] = await t.db
      .insert(juryEvaluations)
      .values({
        eventId: world.event.id,
        gameVersionId: world.games[0]!.versionId,
        jurorId: member.id,
        criteriaSetId: world.set!.id,
      })
      .returning({ id: juryEvaluations.id });
    const response = await member.client.post(`${world.base}/jury/mine/${row!.id}/submit`, {
      scores: scoresAt(world.set!, 1),
    });
    expect(response.status).toBe(409);
    const save = await member.client.put(`${world.base}/jury/mine/${row!.id}/scores`, {
      scores: scoresAt(world.set!, 1),
    });
    expect(save.status).toBe(409);
  });

  it('oyunun kesin sürümü değişince eski sürümün değerlendirmesi puanlanamaz', async () => {
    const world = await setupJury(t, { jurors: 1, games: 1 });
    await assignAll(world.organizer, world.base);
    const juror = world.jurors[0]!;
    const id = await evaluationIdFor(juror, world.base, 'Oyun A');
    await finalizeNewVersion(t, world.games[0]!);
    const response = await juror.client.post(`${world.base}/jury/mine/${id}/submit`, {
      scores: scoresAt(world.set!, 1),
    });
    expect(response.status).toBe(409);
    const list = await juror.client.get(`${world.base}/jury/mine`);
    expect(list.body.items[0].current).toBe(false);
  });

  it('sonuçlar açıklandıktan sonra yeni değerlendirme gönderilemez', async () => {
    const world = await setupJury(t, { jurors: 1, games: 1 });
    await assignAll(world.organizer, world.base);
    const juror = world.jurors[0]!;
    const id = await evaluationIdFor(juror, world.base, 'Oyun A');
    await t.db
      .update(eventSettings)
      .set({ juryResultsAt: new Date(Date.now() - 1000) })
      .where(eq(eventSettings.eventId, world.event.id));
    const response = await juror.client.post(`${world.base}/jury/mine/${id}/submit`, {
      scores: scoresAt(world.set!, 1),
    });
    expect(response.status).toBe(409);
  });
});

describe('kabul testi 14: gönderilmiş puanı yalnızca organizatör, gerekçeyle ve kayıt bırakarak açar', () => {
  async function submittedWorld() {
    const world = await setupJury(t, { jurors: 1, games: 1 });
    await assignAll(world.organizer, world.base);
    const juror = world.jurors[0]!;
    const id = await scoreAndSubmit(juror, world.base, world.set!, 'Oyun A', 0.5, 'İlk görüş');
    return { ...world, juror, id };
  }

  it('gerekçesiz ya da çok kısa gerekçeyle açılmaz', async () => {
    const world = await submittedWorld();
    const url = `${world.base}/jury/evaluations/${world.id}/reopen`;
    expect((await world.organizer.client.post(url, {})).status).toBe(400);
    expect((await world.organizer.client.post(url, { reason: '' })).status).toBe(400);
    expect((await world.organizer.client.post(url, { reason: 'abc' })).status).toBe(400);
    const [row] = await t.db.select().from(juryEvaluations).where(eq(juryEvaluations.id, world.id));
    expect(row?.status).toBe('submitted');
  });

  it('jüri üyesi kendi değerlendirmesini bile açamaz', async () => {
    const world = await submittedWorld();
    const response = await world.juror.client.post(`${world.base}/jury/evaluations/${world.id}/reopen`, {
      reason: 'Fikrimi değiştirdim',
    });
    expect(response.status).toBe(403);
    const [row] = await t.db.select().from(juryEvaluations).where(eq(juryEvaluations.id, world.id));
    expect(row?.status).toBe('submitted');
  });

  it('organizatör gerekçeyle açar; denetim kaydı gerekçeyi ve kimin açtığını taşır; jüri üyesi düzeltip yeniden gönderir', async () => {
    const world = await submittedWorld();
    const reason = 'Jüri üyesi yanlış oyuna puan girdiğini bildirdi';
    const response = await world.organizer.client.post(`${world.base}/jury/evaluations/${world.id}/reopen`, {
      reason,
    });
    expect(response.status).toBe(204);

    const logs = await t.db
      .select()
      .from(auditLogs)
      .where(and(eq(auditLogs.entityId, world.id), eq(auditLogs.action, 'jury_evaluation.reopened')));
    expect(logs).toHaveLength(1);
    expect(logs[0]?.reason).toBe(reason);
    expect(logs[0]?.actorId).toBe(world.organizer.id);
    expect(logs[0]?.eventId).toBe(world.event.id);

    const detail = await world.juror.client.get(`${world.base}/jury/mine/${world.id}`);
    expect(detail.body.status).toBe('draft');
    // Açılınca eski puanlar silinmez: jüri üyesi düzeltmek için onlardan başlar.
    expect(detail.body.scores).toEqual(scoresAt(world.set!, 0.5));
    expect(
      (
        await world.juror.client.post(`${world.base}/jury/mine/${world.id}/submit`, {
          scores: scoresAt(world.set!, 0.9),
        })
      ).status,
    ).toBe(204);
  });

  it('zaten açık değerlendirme yeniden açılmaz', async () => {
    const world = await submittedWorld();
    const url = `${world.base}/jury/evaluations/${world.id}/reopen`;
    expect((await world.organizer.client.post(url, { reason: 'Düzeltme gerekiyor' })).status).toBe(204);
    expect((await world.organizer.client.post(url, { reason: 'Düzeltme gerekiyor' })).status).toBe(409);
  });

  it('jüri ödülü belirlendikten sonra açılmaz; kazananlar temizlenince açılır', async () => {
    const world = await submittedWorld();
    const category = await world.organizer.client.post(`${world.base}/award-categories`, {
      name: 'En iyi oyun',
      kind: 'jury',
    });
    const winners = await world.organizer.client.put(
      `${world.base}/award-categories/${category.body.id}/awards`,
      {
        winners: [{ gameId: world.games[0]!.id }],
      },
    );
    expect(winners.status).toBe(204);
    const url = `${world.base}/jury/evaluations/${world.id}/reopen`;
    expect((await world.organizer.client.post(url, { reason: 'Düzeltme gerekiyor' })).status).toBe(409);

    await world.organizer.client.put(`${world.base}/award-categories/${category.body.id}/awards`, {
      winners: [],
    });
    expect((await world.organizer.client.post(url, { reason: 'Düzeltme gerekiyor' })).status).toBe(204);
  });

  it('sonuçlar açıklandıktan sonra açılmaz', async () => {
    const world = await submittedWorld();
    await t.db
      .update(eventSettings)
      .set({ juryResultsAt: new Date(Date.now() - 1000) })
      .where(eq(eventSettings.eventId, world.event.id));
    const response = await world.organizer.client.post(`${world.base}/jury/evaluations/${world.id}/reopen`, {
      reason: 'Düzeltme gerekiyor',
    });
    expect(response.status).toBe(409);
    const [row] = await t.db.select().from(juryEvaluations).where(eq(juryEvaluations.id, world.id));
    expect(row?.status).toBe('submitted');
  });

  it('eski ölçüt sürümüne ait gönderilmiş değerlendirme açılmaz', async () => {
    const world = await submittedWorld();
    await t.db.update(criteriaSets).set({ status: 'retired' }).where(eq(criteriaSets.id, world.set!.id));
    const response = await world.organizer.client.post(`${world.base}/jury/evaluations/${world.id}/reopen`, {
      reason: 'Düzeltme gerekiyor',
    });
    expect(response.status).toBe(409);
  });

  it('başka etkinliğin değerlendirmesi bulunamadı döner', async () => {
    const world = await submittedWorld();
    const other = await setupJury(t, { jurors: 1, games: 1 });
    const response = await other.organizer.client.post(`${other.base}/jury/evaluations/${world.id}/reopen`, {
      reason: 'Düzeltme gerekiyor',
    });
    expect(response.status).toBe(404);
  });
});

describe('sıralama', () => {
  it('ağırlıklı ortalamaya göre sıralar; eşitlikte ağırlığı yüksek ölçüt belirler; gönderilmemiş puan sayılmaz', async () => {
    const world = await setupJury(t, { jurors: 2, games: 3 });
    await assignAll(world.organizer, world.base);
    const [alice, bob] = world.jurors;
    // Oyun A: iki jüri de yüksek; Oyun B: ortalama; Oyun C: yalnızca bir jüri puanladı ama çok düşük.
    await scoreAndSubmit(alice!, world.base, world.set!, 'Oyun A', 1);
    await scoreAndSubmit(bob!, world.base, world.set!, 'Oyun A', 0.8);
    await scoreAndSubmit(alice!, world.base, world.set!, 'Oyun B', 0.5);
    await scoreAndSubmit(bob!, world.base, world.set!, 'Oyun B', 0.5);
    await scoreAndSubmit(alice!, world.base, world.set!, 'Oyun C', 0);
    // Bob'un Oyun C değerlendirmesi taslak kalır, sıralamaya girmez.
    const bobC = await evaluationIdFor(bob!, world.base, 'Oyun C');
    await bob!.client.put(`${world.base}/jury/mine/${bobC}/scores`, { scores: scoresAt(world.set!, 1) });

    const ranking = await world.organizer.client.get(`${world.base}/jury/ranking`);
    expect(ranking.status).toBe(200);
    const rows = ranking.body.games as {
      title: string;
      rank: number | null;
      score: number | null;
      waitingOn: string[];
    }[];
    expect(rows.map((row) => [row.title, row.rank])).toEqual([
      ['Oyun A', 1],
      ['Oyun B', 2],
      ['Oyun C', 3],
    ]);
    expect(rows[0]!.score).toBeGreaterThan(rows[1]!.score!);
    expect(rows[2]!.score).toBe(0);
    expect(rows[2]!.waitingOn).toEqual(['Jüri 2']);
    expect(ranking.body.missing).toBe(1);
    expect(ranking.body.results.announced).toBe(false);
  });
});
