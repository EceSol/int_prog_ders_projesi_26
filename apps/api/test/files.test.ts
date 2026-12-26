import { DEFAULT_THEME_TOKENS } from '@gamejam/shared';
import { and, eq, sql } from 'drizzle-orm';
import { readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditLogs, events, eventSettings, files, storageUsage } from '../src/db/schema/index.js';
import { ScanUnavailableError } from '../src/modules/files/file-scanner.js';
import { FilesProcessor } from '../src/modules/files/files.processor.js';
import { FilesService } from '../src/modules/files/files.service.js';
import { createTestApp, MALWARE_MARKER, type TestApp } from './support/app.js';

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());

/** 1×1 piksellik gerçek bir PNG. */
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);
const PDF = Buffer.from('%PDF-1.4\n1 0 obj << >> endobj\ntrailer << >>\n%%EOF\n');
const EXE = Buffer.concat([Buffer.from('MZ'), Buffer.alloc(200, 0x90)]);

async function organizerOf(eventId: string) {
  const user = await t.createUser();
  await t.grant(user.id, eventId, 'organizer');
  return { user, client: await t.signIn(user) };
}

const scan = (fileId: string, isLast = false) => t.app.get(FilesProcessor).process({ fileId }, { isLast });
const fileRow = async (id: string) => (await t.db.select().from(files).where(eq(files.id, id)))[0]!;
const themeUpload = (eventId: string) => `/api/events/${eventId}/files/theme-image`;

describe('dosya yükleme ve tarama', () => {
  it('yüklenen dosya taranmadan açılmaz; temizse güvenli başlıklarla iner', async () => {
    const event = await t.createEvent();
    const { client } = await organizerOf(event.id);
    const uploaded = await client.upload(themeUpload(event.id), { name: 'logo.png', content: PNG });
    expect(uploaded.status).toBe(201);
    expect(uploaded.body).toMatchObject({
      status: 'quarantined',
      mimeType: 'image/png',
      sizeBytes: PNG.length,
    });

    const early = await client.get(`/api/files/${uploaded.body.id}`);
    expect([early.status, early.body.error.code]).toEqual([409, 'INVALID_STATE']);

    await scan(uploaded.body.id);
    expect((await fileRow(uploaded.body.id)).status).toBe('clean');
    const download = await client.get(`/api/files/${uploaded.body.id}`);
    expect(download.status).toBe(200);
    expect(download.bytes.equals(PNG)).toBe(true);
    expect(download.headers.get('content-type')).toBe('image/png');
    expect(download.headers.get('x-content-type-options')).toBe('nosniff');
    expect(download.headers.get('content-security-policy')).toContain('sandbox');
    expect(download.headers.get('cache-control')).toContain('no-store');
    expect(download.headers.get('content-disposition')).toMatch(/^attachment;/);
  });

  it('kabul testi 19: zararlı içerik reddedilir, içeriği silinir, kullandığı alan geri verilir', async () => {
    const event = await t.createEvent();
    const { client, user } = await organizerOf(event.id);
    const content = Buffer.concat([PNG, Buffer.from(MALWARE_MARKER)]);
    const uploaded = await client.upload(themeUpload(event.id), { name: 'kapak.png', content });
    expect(uploaded.status).toBe(201);

    await scan(uploaded.body.id);
    const row = await fileRow(uploaded.body.id);
    expect(row).toMatchObject({ status: 'rejected', scanDetail: 'Gamejam.Test.Isaret' });
    expect(row.deletedAt).not.toBeNull();
    expect(await readdir(t.env.STORAGE_DIR)).not.toContain(row.storageKey);
    const [usage] = await t.db
      .select()
      .from(storageUsage)
      .where(and(eq(storageUsage.eventId, event.id), eq(storageUsage.userId, user.id)));
    expect(usage?.usedBytes).toBe(0);
    const audit = await t.db.select().from(auditLogs).where(eq(auditLogs.entityId, row.id));
    expect(audit.map((entry) => entry.action)).toEqual(
      expect.arrayContaining(['file.uploaded', 'file.rejected']),
    );
    expect((await client.get(`/api/files/${row.id}`)).status).toBe(404);
  });

  it('kabul testi 19: türü ya da uzantısı izin dışı dosya hiç kaydedilmez', async () => {
    const event = await t.createEvent();
    const { client } = await organizerOf(event.id);
    const before = await readdir(t.env.STORAGE_DIR);
    for (const file of [
      { name: 'logo.png', content: EXE }, // adı resim, içi program
      { name: 'logo.exe', content: PNG }, // içi resim, adı program
      { name: 'logo.png', content: PDF }, // izin verilen başka tür
      { name: 'logo.svg', content: Buffer.from('<svg onload="alert(1)"/>') },
    ]) {
      const response = await client.upload(themeUpload(event.id), file);
      expect([response.status, response.body.error.code], file.name).toEqual([422, 'FILE_REJECTED']);
    }
    expect(await t.db.select().from(files).where(eq(files.eventId, event.id))).toHaveLength(0);
    expect(await readdir(t.env.STORAGE_DIR)).toEqual(before);
  });

  it('boyut sınırını aşan dosya akış sırasında kesilir (413)', async () => {
    const event = await t.createEvent();
    const { client } = await organizerOf(event.id);
    const big = Buffer.concat([PNG, Buffer.alloc(5 * 1024 * 1024)]);
    const response = await client.upload(themeUpload(event.id), { name: 'buyuk.png', content: big });
    expect([response.status, response.body.error.code]).toEqual([413, 'PAYLOAD_TOO_LARGE']);
    expect(await t.db.select().from(files).where(eq(files.eventId, event.id))).toHaveLength(0);
  });

  it('kişinin depolama kotası dolunca yükleme reddedilir', async () => {
    const event = await t.createEvent();
    await t.db
      .update(eventSettings)
      .set({ userStorageLimitBytes: PNG.length * 2 })
      .where(eq(eventSettings.eventId, event.id));
    const { client } = await organizerOf(event.id);
    expect((await client.upload(themeUpload(event.id), { name: 'a.png', content: PNG })).status).toBe(201);
    expect((await client.upload(themeUpload(event.id), { name: 'b.png', content: PNG })).status).toBe(201);
    const third = await client.upload(themeUpload(event.id), { name: 'c.png', content: PNG });
    expect([third.status, third.body.error.code]).toEqual([422, 'FILE_REJECTED']);
    expect(await t.db.select().from(files).where(eq(files.eventId, event.id))).toHaveLength(2);
  });

  it('tarayıcı çalışmazsa dosya karantinada bekler; son denemede de olmazsa kullanılamaz kalır', async () => {
    const event = await t.createEvent();
    const { client } = await organizerOf(event.id);
    const { body } = await client.upload(themeUpload(event.id), { name: 'a.png', content: PNG });
    t.scanner.failure = new ScanUnavailableError('Virüs imzaları güncel değil');
    try {
      await expect(scan(body.id)).rejects.toThrow(ScanUnavailableError);
      expect((await fileRow(body.id)).status).toBe('quarantined');
      await scan(body.id, true);
      expect((await fileRow(body.id)).status).toBe('scan_failed');
    } finally {
      t.scanner.failure = undefined;
    }
    expect((await client.get(`/api/files/${body.id}`)).status).toBe(409);
  });

  it('jüri tema görseli yükleyemez; başka etkinliğin organizatörü dosyayı göremez', async () => {
    const [event, other] = [await t.createEvent(), await t.createEvent()];
    const jury = await t.createUser();
    await t.grant(jury.id, event.id, 'jury');
    const juryClient = await t.signIn(jury);
    expect((await juryClient.upload(themeUpload(event.id), { name: 'a.png', content: PNG })).status).toBe(
      403,
    );

    const { client } = await organizerOf(event.id);
    const { body } = await client.upload(themeUpload(event.id), { name: 'a.png', content: PNG });
    await scan(body.id);
    const outsider = (await organizerOf(other.id)).client;
    expect((await outsider.get(`/api/files/${body.id}`)).status).toBe(404);
    expect((await juryClient.get(`/api/files/${body.id}`)).status).toBe(404);
  });

  it('Türkçe dosya adı bozulmadan saklanır ve indirme başlığına doğru yazılır', async () => {
    const event = await t.createEvent();
    const { client } = await organizerOf(event.id);
    const { body } = await client.upload(themeUpload(event.id), {
      name: 'Öğrenci Şenliği.png',
      content: PNG,
    });
    expect(body.originalName).toBe('Öğrenci Şenliği.png');
    await scan(body.id);
    const download = await client.get(`/api/files/${body.id}`);
    expect(download.headers.get('content-disposition')).toContain(
      `filename*=UTF-8''${encodeURIComponent('Öğrenci Şenliği.png')}`,
    );
  });

  it('diskte bulunamayan dosya worker sürecini düşürmez; denemeler bitince taranamadı olur, sonra yeniden kuyruğa alınır', async () => {
    const event = await t.createEvent();
    const { client } = await organizerOf(event.id);
    const { body } = await client.upload(themeUpload(event.id), { name: 'a.png', content: PNG });
    const row = await fileRow(body.id);
    const stored = path.join(t.env.STORAGE_DIR, row.storageKey);
    const { rm } = await import('node:fs/promises');
    await rm(stored);
    await expect(scan(body.id)).rejects.toThrow();
    await scan(body.id, true);
    expect((await fileRow(body.id)).status).toBe('scan_failed');

    await writeFile(stored, PNG); // Disk geri geldi.
    await t.app.get(FilesProcessor).retryFailed();
    expect((await fileRow(body.id)).status).toBe('quarantined');
    await scan(body.id);
    expect((await fileRow(body.id)).status).toBe('clean');
  });

  it('reddedilen dosyanın içeriği silinemediyse sonraki denemede silinir', async () => {
    const event = await t.createEvent();
    const { client } = await organizerOf(event.id);
    const { body } = await client.upload(themeUpload(event.id), { name: 'a.png', content: PNG });
    const row = await fileRow(body.id);
    await t.db.update(files).set({ status: 'rejected', deletedAt: new Date() }).where(eq(files.id, row.id));
    expect(await readdir(t.env.STORAGE_DIR)).toContain(row.storageKey);
    await scan(row.id);
    expect(await readdir(t.env.STORAGE_DIR)).not.toContain(row.storageKey);
  });

  it('saatlik süpürme yalnızca içeriği hâlâ diskte duran reddedilmiş dosyaya silme işi açar', async () => {
    const event = await t.createEvent();
    const { client } = await organizerOf(event.id);
    const kept = (await client.upload(themeUpload(event.id), { name: 'a.png', content: PNG })).body.id;
    const gone = (await client.upload(themeUpload(event.id), { name: 'b.png', content: PNG })).body.id;
    await t.db
      .update(files)
      .set({ status: 'rejected', deletedAt: new Date() })
      .where(eq(files.eventId, event.id));
    const { rm } = await import('node:fs/promises');
    await rm(path.join(t.env.STORAGE_DIR, (await fileRow(gone)).storageKey));
    // Yüklemenin açtığı tarama işleri bitmiş sayılır; süpürme ancak canlı işi olmayan dosyaya bakar.
    await t.db.execute(sql`update pgboss.job set state = 'completed' where name = 'file.scan'
      and data ->> 'fileId' in (${kept}, ${gone})`);
    await t.app.get(FilesProcessor).retryFailed();
    const queued = await t.db.execute<{
      fileId: string;
    }>(sql`select data ->> 'fileId' as "fileId" from pgboss.job
      where name = 'file.scan' and state = 'created' and data ->> 'fileId' in (${kept}, ${gone})`);
    expect(queued.rows.map((row) => row.fileId)).toEqual([kept]);
  });

  it('tema görseli herkese ancak etkinlik yayındayken açılır', async () => {
    const event = await t.createEvent();
    const { client } = await organizerOf(event.id);
    const { body } = await client.upload(themeUpload(event.id), { name: 'a.png', content: PNG });
    await scan(body.id);
    const visitor = t.client();
    expect((await visitor.get(`/api/public/files/${body.id}`)).status).toBe(404);
    await t.db.update(events).set({ status: 'published' }).where(eq(events.id, event.id));
    const response = await visitor.get(`/api/public/files/${body.id}`);
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toContain('public');
    expect(response.bytes.equals(PNG)).toBe(true);
  });
});

describe('kabul testi 06: başkasının transkriptine erişim engellenir', () => {
  async function transcriptOf(eventId: string) {
    const owner = await t.createUser();
    const { file } = await t.app.get(FilesService).store(
      { userId: owner.id, requestId: 'test' },
      {
        eventId,
        purpose: 'transcript',
        upload: { originalname: 'transkript.pdf', size: PDF.length, buffer: PDF },
      },
    );
    await scan(file.id);
    return { owner, file };
  }

  it('başka öğrenci ve başka etkinliğin organizatörü göremez; sahibi ve organizatör görür', async () => {
    const [event, other] = [await t.createEvent(), await t.createEvent()];
    const { owner, file } = await transcriptOf(event.id);
    const path = `/api/files/${file.id}`;

    const stranger = await t.signIn(await t.createUser());
    const otherOrganizer = (await organizerOf(other.id)).client;
    for (const client of [stranger, otherOrganizer, t.client()]) {
      expect([401, 404]).toContain((await client.get(path)).status);
    }

    const ownerClient = await t.signIn(owner);
    const own = await ownerClient.get(path);
    expect(own.status).toBe(200);
    expect(own.headers.get('content-disposition')).toContain("filename*=UTF-8''transkript.pdf");

    const organizer = (await organizerOf(event.id)).client;
    expect((await organizer.get(path)).status).toBe(200);
    const opened = await t.db
      .select()
      .from(auditLogs)
      .where(and(eq(auditLogs.entityId, file.id), eq(auditLogs.action, 'file.opened')));
    expect(opened).toHaveLength(1); // Sahibinin kendi bakışı kaydedilmez, organizatörünki kaydedilir.
  });
});

it('tema dosyası durumu yalnız yetkili etkinlikte okunur ve reddedilen dosyada görünür', async () => {
  const event = await t.createEvent({ status: 'published' });
  const { client } = await organizerOf(event.id);
  const other = await t.createEvent();
  const stranger = (await organizerOf(other.id)).client;
  const content = Buffer.concat([PNG, Buffer.from(MALWARE_MARKER)]);
  const { body } = await client.upload(themeUpload(event.id), { name: 'kapak.png', content });
  const suffix = '/' + body.id;
  expect((await client.get(themeUpload(event.id) + suffix)).body).toEqual({ status: 'quarantined' });
  expect((await stranger.get(themeUpload(event.id) + suffix)).status).toBe(403);
  expect((await stranger.get(themeUpload(other.id) + suffix)).status).toBe(404);
  await scan(body.id);
  expect((await client.get(themeUpload(event.id) + suffix)).body).toEqual({ status: 'rejected' });
  expect((await t.client().get('/api/public/files' + suffix)).status).toBe(404);
});

it('yalnız temiz görseller geçerli temaya girer; kaldırma ve arşiv eski sürümleri değiştirmez', async () => {
  const slug = 'arsivli-tema-gorselleri';
  const event = await t.createEvent({ slug, status: 'published' });
  const { client } = await organizerOf(event.id);
  const upload = await client.upload(themeUpload(event.id), { name: 'logo.png', content: PNG });
  expect(upload.status).toBe(201);
  const id: string = upload.body.id;
  const path = '/api/events/' + event.id;
  const publicPath = '/api/public/events/' + slug;
  const theme = { ...DEFAULT_THEME_TOKENS, logoFileId: id, coverFileId: id, backgroundFileId: id };
  const visitor = t.client();
  expect((await visitor.get('/api/public/files/' + id)).status).toBe(404);
  expect((await client.post(path + '/themes', theme)).status).toBe(400);
  await scan(id);
  expect((await client.get(themeUpload(event.id) + '/' + id)).body).toEqual({ status: 'clean' });
  const saved = await client.post(path + '/themes', theme);
  expect(saved.status).toBe(201);
  const originalImages = { logoFileId: id, coverFileId: id, backgroundFileId: id };
  expect((await visitor.get(publicPath)).body.themeImages).toEqual(originalImages);
  expect((await visitor.get('/api/public/files/' + id)).bytes.equals(PNG)).toBe(true);

  const removed = await client.post(path + '/themes', { ...theme, logoFileId: null });
  expect(removed.status).toBe(201);
  expect((await visitor.get(publicPath)).body.themeImages).toEqual({ ...originalImages, logoFileId: null });
  expect((await client.get(path + '/themes')).body.items).toEqual(
    expect.arrayContaining([expect.objectContaining({ id: saved.body.id, logoFileId: id })]),
  );

  expect((await client.post(path + '/themes/' + saved.body.id + '/activate')).status).toBe(204);
  expect((await client.post(path + '/archive', { reason: 'Etkinlik tamamlandı.' })).status).toBe(204);
  await t.db
    .update(eventSettings)
    .set({ activeThemeVersionId: removed.body.id })
    .where(eq(eventSettings.eventId, event.id));
  expect((await visitor.get(publicPath)).body.themeImages).toEqual(originalImages);
  expect((await visitor.get('/api/public/files/' + id)).status).toBe(200);
  expect((await client.upload(themeUpload(event.id), { name: 'gec.png', content: PNG })).status).toBe(409);
});
