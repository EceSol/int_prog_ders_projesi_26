import { and, eq, sql } from 'drizzle-orm';
import sharp from 'sharp';
import { afterAll, beforeAll, expect, it } from 'vitest';
import {
  auditLogs,
  events,
  files,
  mediaLikes,
  mediaPhotos,
  mediaReports,
  teamGenerations,
  teams,
} from '../src/db/schema/index.js';
import { FileStorage } from '../src/modules/files/file-storage.js';
import { FilesProcessor } from '../src/modules/files/files.processor.js';
import { RetentionService } from '../src/modules/retention/retention.service.js';
import { createTestApp, type TestApp, type TestClient, waitForBlockedQueries } from './support/app.js';

let t: TestApp;
let eventId: string;
let otherEventId: string;
let author: TestClient;
let reader: TestClient;
let organizer: TestClient;
let admin: TestClient;
let outsider: TestClient;
let authorId: string;
let readerId: string;
let organizerId: string;
let outsiderId: string;
const slug = 'medya-denemesi';
const publicFeed = '/api/public/events/' + slug + '/media';
const base = () => '/api/events/' + eventId + '/media';
const publicPhoto = (id: string, size = 'medium') => '/api/public/media/photos/' + id + '/' + size;
const panelPhoto = (id: string) => base() + '/photos/' + id + '/medium';
const visitor = () => t.client();
const scan = (fileId: string) => t.app.get(FilesProcessor).process({ fileId }, { isLast: true });
const reason = 'Gönderi kuralları incelendi.';

beforeAll(async () => {
  t = await createTestApp({ RETENTION_DAYS: '30' });
  eventId = (await t.createEvent({ slug, status: 'published' })).id;
  otherEventId = (await t.createEvent({ status: 'published' })).id;
  const a = await t.createUser();
  const r = await t.createUser();
  const o = await t.createUser();
  const x = await t.createUser();
  authorId = a.id;
  readerId = r.id;
  organizerId = o.id;
  outsiderId = x.id;
  await t.grant(a.id, eventId, 'participant');
  await t.grant(r.id, eventId, 'assistant');
  await t.grant(o.id, eventId, 'organizer');
  await t.grant(o.id, otherEventId, 'organizer');
  await t.grant(x.id, otherEventId, 'participant');
  author = await t.signIn(a);
  reader = await t.signIn(r);
  organizer = await t.signIn(o);
  outsider = await t.signIn(x);
  admin = await t.signIn(await t.createUser({ isAdmin: true }));
});

afterAll(() => t?.close());

async function post(
  description: string,
  extra: Record<string, unknown> = {},
  client = author,
  path = base(),
) {
  const response = await client.post(path, { description, visibility: 'event', ...extra });
  expect(response.status).toBe(201);
  return response.body.id as string;
}

async function photoPost(path: string, description: string, content: Buffer, visibility = 'public') {
  const form = new FormData();
  form.append('data', JSON.stringify({ description, visibility }));
  form.append('photos', new Blob([new Uint8Array(content)]), 'atolye.jpg');
  const response = await author.multipart(path, form);
  expect(response.status).toBe(201);
  const id = response.body.id as string;
  const [photo] = await t.db.select().from(mediaPhotos).where(eq(mediaPhotos.postId, id));
  return { id, fileId: photo!.fileId, smallKey: photo!.smallKey, mediumKey: photo!.mediumKey };
}

const picture = (width = 1280, height = 720) =>
  sharp({
    create: { width, height, channels: 3, background: '#456789' },
  })
    .withExif({ IFD0: { Artist: 'Deneme Kişisi' } })
    .jpeg()
    .toBuffer();

it('etkinlik kapsamını, organizatör onayını, etiket kaldırmayı ve açık veri alanlarını denetler', async () => {
  const eventOnly = await post('Etkinliğe özel paylaşım');
  const pending = await post('Herkese açık paylaşım', { visibility: 'public', taggedUserIds: [readerId] });
  expect((await outsider.get(base())).status).toBe(403);
  expect((await visitor().get(base())).status).toBe(401);
  expect((await reader.get(base() + '/wall')).status).toBe(403);
  expect((await reader.get(base())).body.items.map((item: { id: string }) => item.id)).toContain(eventOnly);
  expect((await reader.get(base())).body.items.map((item: { id: string }) => item.id)).not.toContain(pending);
  expect((await visitor().get(publicFeed)).body.items).toEqual([]);
  expect(
    (await reader.post(base() + '/' + pending + '/moderate', { action: 'approve', reason })).status,
  ).toBe(403);
  expect(
    (await organizer.post(base() + '/' + pending + '/moderate', { action: 'approve', reason })).status,
  ).toBe(204);
  const published = (await visitor().get(publicFeed)).body.items;
  expect(published).toEqual([
    expect.objectContaining({
      id: pending,
      authorName: 'Test Kişisi',
      tags: [{ name: 'Test Kişisi' }],
    }),
  ]);
  expect(JSON.stringify(published)).not.toContain(readerId);
  expect(JSON.stringify(published)).not.toContain('@ornek.test');
  expect((await organizer.get(base() + '/wall')).body).toEqual(published);
  expect((await reader.delete(base() + '/' + pending + '/tag')).status).toBe(204);
  expect((await visitor().get(publicFeed)).body.items[0].tags).toEqual([]);
});

it('karantina, güvenli WebP boyutları, bozuk görsel ve gizleme doğrudan dosya adresinde çalışır', async () => {
  const { id, fileId } = await photoPost(base(), 'Fotoğraflı paylaşım', await picture());
  const target = base() + '/' + id;
  expect((await author.get(panelPhoto(fileId))).status).toBe(404);
  expect((await organizer.get(panelPhoto(fileId))).status).toBe(404);
  expect((await visitor().get(publicPhoto(fileId))).status).toBe(404);
  expect((await organizer.post(target + '/moderate', { action: 'approve', reason })).status).toBe(409);
  await scan(fileId);
  expect((await author.get('/api/files/' + fileId)).status).toBe(404);
  expect((await visitor().get('/api/public/files/' + fileId)).status).toBe(404);
  expect((await reader.get(panelPhoto(fileId))).status).toBe(404);
  const preview = await author.get(panelPhoto(fileId));
  expect(preview.status).toBe(200);
  expect(preview.headers.get('cache-control')).toBe('private, no-store');
  const info = await sharp(preview.bytes).metadata();
  expect(info).toMatchObject({ format: 'webp', width: 1200, height: 675 });
  expect(info.exif).toBeUndefined();
  const [source] = await t.db.select().from(files).where(eq(files.id, fileId));
  expect(await t.app.get(FileStorage).exists(source!.storageKey)).toBe(false);
  expect((await organizer.post(target + '/moderate', { action: 'approve', reason })).status).toBe(204);
  const small = await visitor().get(publicPhoto(fileId, 'small'));
  expect(small.status).toBe(200);
  expect(await sharp(small.bytes).metadata()).toMatchObject({ width: 480, height: 270, format: 'webp' });
  const message = 'Fotoğraf incelemeye alındı.';
  expect((await organizer.post(target + '/moderate', { action: 'hide', reason: message })).status).toBe(204);
  expect((await visitor().get(publicPhoto(fileId))).status).toBe(404);
  expect((await reader.get(panelPhoto(fileId))).status).toBe(404);
  expect((await author.get(panelPhoto(fileId))).status).toBe(404);
  expect((await organizer.get(panelPhoto(fileId))).status).toBe(200);
  const [audit] = await t.db
    .select()
    .from(auditLogs)
    .where(and(eq(auditLogs.entityId, id), eq(auditLogs.action, 'media.hide')));
  expect(audit).toMatchObject({ actorId: organizerId, eventId, reason: message });
  expect((await admin.post(target + '/moderate', { action: 'restore', reason })).status).toBe(204);
  expect((await visitor().get(publicPhoto(fileId))).status).toBe(200);

  for (const input of [Buffer.from([0xff, 0xd8, 0xff, 0x01]), await picture(7000, 6000)]) {
    const broken = await photoPost(base(), 'Reddedilecek görüntü', input, 'event');
    await scan(broken.fileId);
    const [file] = await t.db.select().from(files).where(eq(files.id, broken.fileId));
    expect(file).toMatchObject({ status: 'rejected', deletedAt: expect.any(Date) });
    expect((await author.get(panelPhoto(broken.fileId))).status).toBe(404);
  }
});

it('silinen gönderinin fotoğrafı hemen diskten kalkar', async () => {
  const { id, fileId, smallKey, mediumKey } = await photoPost(base(), 'Silinecek', await picture(), 'event');
  await scan(fileId);
  const storage = t.app.get(FileStorage);
  expect(await storage.exists(mediumKey)).toBe(true);
  expect((await author.delete(base() + '/' + id)).status).toBe(204);
  expect(await storage.exists(smallKey)).toBe(false);
  expect(await storage.exists(mediumKey)).toBe(false);
  expect((await organizer.get(panelPhoto(fileId))).status).toBe(404);
});

it('eşzamanlı beğenileri tek satırda tutar, bir kişiden ikinci bildirimi almaz', async () => {
  const id = await post('Etkileşim denemesi');
  const path = base() + '/' + id;
  let requests: ReturnType<TestClient['post']>[] = [];
  await t.db.transaction(async (tx) => {
    await tx.select().from(events).where(eq(events.id, eventId)).for('no key update');
    requests = [reader.post(path + '/like'), reader.post(path + '/like')];
    await waitForBlockedQueries(t.db, 2);
  });
  expect((await Promise.all(requests)).map(({ status }) => status)).toEqual([204, 204]);
  expect(await t.db.select().from(mediaLikes).where(eq(mediaLikes.postId, id))).toHaveLength(1);
  await expect(t.db.insert(mediaLikes).values({ eventId, postId: id, userId: readerId })).rejects.toThrow();
  expect((await reader.post(path + '/reports', { reason })).status).toBe(204);
  expect((await reader.post(path + '/reports', { reason })).status).toBe(409);
  expect((await reader.get(base() + '/reports')).status).toBe(403);
  expect((await admin.get(base() + '/reports')).body.items).toEqual(
    expect.arrayContaining([expect.objectContaining({ postId: id, reason })]),
  );
  const notices = (await organizer.get('/api/events/' + eventId + '/announcements')).body.personal;
  expect(notices).toEqual(expect.arrayContaining([expect.objectContaining({ title: 'Paylaşım bildirimi' })]));
  const [report] = await t.db.select().from(mediaReports).where(eq(mediaReports.postId, id));
  expect((await organizer.post(base() + '/reports/' + report!.id + '/close', { reason })).status).toBe(204);
  expect((await reader.post(path + '/reports', { reason })).status).toBe(409);
  expect((await organizer.get(base() + '/reports')).body.items).not.toEqual(
    expect.arrayContaining([expect.objectContaining({ postId: id })]),
  );
  const [audit] = await t.db.select().from(auditLogs).where(eq(auditLogs.entityId, report!.id));
  expect(audit).toMatchObject({ action: 'media.report_closed', reason, details: { postId: id } });
});

it('başka etkinliğin takımını ve kişisini reddeder; yazarlık ve yorum sınırını uygular', async () => {
  const [generation] = await t.db
    .insert(teamGenerations)
    .values({
      eventId: otherEventId,
      version: 1,
      seed: 'örnek',
      rules: { teamCount: 1, programmersPerTeam: 1, designersPerTeam: 1 },
      rosterHash: 'örnek',
      preview: [],
      createdBy: organizerId,
    })
    .returning();
  const [team] = await t.db
    .insert(teams)
    .values({
      eventId: otherEventId,
      generationId: generation!.id,
      name: 'Örnek takım',
      number: 1,
    })
    .returning();
  const data = { description: 'Kapsam denemesi', visibility: 'event' };
  expect((await author.post(base(), { ...data, taggedUserIds: [outsiderId] })).status).toBe(404);
  expect((await author.post(base(), { ...data, teamId: team!.id })).status).toBe(404);
  const id = await post(data.description);
  const path = base() + '/' + id;
  expect(
    (
      await organizer.post('/api/events/' + otherEventId + '/media/' + id + '/moderate', {
        action: 'hide',
        reason,
      })
    ).status,
  ).toBe(404);
  expect((await reader.patch(path, data)).status).toBe(404);
  expect((await organizer.delete(path)).status).toBe(404);
  const plain = '<b>Düz metin</b>';
  const comment = await reader.post(path + '/comments', { body: plain });
  expect(comment.status).toBe(201);
  const feed = await author.get(base() + '?postId=' + id);
  expect(feed.body.items[0].comments).toEqual([expect.objectContaining({ body: plain, mine: false })]);
  const commentPath = path + '/comments/' + comment.body.id;
  expect((await author.delete(commentPath)).status).toBe(404);
  expect((await reader.delete(commentPath)).status).toBe(204);
  const unwanted = await reader.post(path + '/comments', { body: 'Uygunsuz yorum' });
  expect((await organizer.delete(path + '/comments/' + unwanted.body.id)).status).toBe(204);
  const [removal] = await t.db.select().from(auditLogs).where(eq(auditLogs.entityId, unwanted.body.id));
  expect(removal).toMatchObject({ action: 'media.comment_removed', actorId: organizerId });
  expect((await author.delete(path)).status).toBe(204);
  expect((await reader.post(path + '/like')).status).toBe(404);
});

it('video sağlayıcısını ve adres biçimini doğrular, bağlantıyı standart biçimde saklar', async () => {
  for (const videoUrl of [
    'javascript:alert(1)',
    'http://youtu.be/AbCdEfGh_12',
    'https://youtube.com.ornek.test/watch?v=AbCdEfGh_12',
    'https://youtube.com@ornek.test/watch?v=AbCdEfGh_12',
    'https://youtube.com/redirect?q=https://ornek.test',
    'https://vimeo.com:444/12345',
    'https://vimeo.com/yonlendir',
  ]) {
    const result = await author.post(base(), {
      description: 'Video denemesi',
      visibility: 'event',
      videoUrl,
    });
    expect(result.status, videoUrl).toBe(400);
  }
  const id = await post('Video bağlantısı', { videoUrl: 'https://youtu.be/AbCdEfGh_12?si=ornek' });
  const vimeo = await post('Vimeo bağlantısı', { videoUrl: 'https://vimeo.com/7654321' });
  expect((await author.get(base() + '?postId=' + id)).body.items[0].videoUrl).toBe(
    'https://www.youtube.com/watch?v=AbCdEfGh_12',
  );
  expect((await author.get(base() + '?postId=' + vimeo)).body.items[0].videoUrl).toBe(
    'https://vimeo.com/7654321',
  );
});

it('arşiv yazmayı kapatır, herkese açık onaylı gönderileri ve yalnız kalması gereken dosyaları tutar', async () => {
  const slug = 'medya-arsiv-denemesi';
  const { id } = await t.createEvent({ slug, status: 'published', year: 2023 });
  await t.grant(organizerId, id, 'organizer');
  await t.grant(authorId, id, 'participant');
  const path = '/api/events/' + id + '/media';
  const original = await picture();
  const kept = await photoPost(path, 'Arşivde yayımlanan', original);
  const pending = await photoPost(path, 'Arşivde onaysız', original);
  const hidden = await photoPost(path, 'Arşivde gizli', original, 'event');
  const internal = await photoPost(path, 'Arşivde etkinliğe özel', original, 'event');
  for (const item of [kept, pending, hidden, internal]) await scan(item.fileId);
  expect((await organizer.post(`${path}/${kept.id}/moderate`, { action: 'approve', reason })).status).toBe(
    204,
  );
  expect((await organizer.post(`${path}/${hidden.id}/moderate`, { action: 'hide', reason })).status).toBe(
    204,
  );
  expect((await organizer.post('/api/events/' + id + '/archive', { reason })).status).toBe(204);
  expect((await organizer.post(`${path}/${pending.id}/moderate`, { action: 'approve', reason })).status).toBe(
    409,
  );
  expect((await organizer.post(path, { description: 'Geç gönderi', visibility: 'event' })).status).toBe(409);
  await t.db
    .update(events)
    .set({ archivedAt: sql`now() - interval '45 days'` })
    .where(eq(events.id, id));
  await t.app.get(RetentionService).tick();
  await t.app.get(RetentionService).tick();
  const archive = await visitor().get('/api/public/media/archive?event=' + slug + '&year=2023');
  expect(archive.body.items).toEqual([expect.objectContaining({ id: kept.id })]);
  expect((await visitor().get('/api/public/media/archive?event=' + slug + '&year=2024')).body.items).toEqual(
    [],
  );
  expect((await visitor().get('/api/public/events/' + slug + '/media')).body.items).toEqual(
    archive.body.items,
  );
  const storage = t.app.get(FileStorage);
  for (const item of [pending, hidden]) {
    expect(await storage.exists(item.smallKey)).toBe(false);
    expect(await storage.exists(item.mediumKey)).toBe(false);
    expect((await organizer.get(path + '/photos/' + item.fileId + '/medium')).status).toBe(404);
  }
  expect((await visitor().get(publicPhoto(kept.fileId))).status).toBe(200);
  expect((await organizer.get(path + '/photos/' + internal.fileId + '/medium')).status).toBe(200);
  expect((await visitor().get(publicPhoto(internal.fileId))).status).toBe(404);
  const review = await organizer.get(path + '/moderation');
  expect(review.body.items).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ id: pending.id }),
      expect.objectContaining({ id: hidden.id }),
    ]),
  );
});
