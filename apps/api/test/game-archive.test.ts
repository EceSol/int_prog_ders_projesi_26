import { describe, expect, it } from 'vitest';
import { ArchiveError, ARCHIVE_LIMITS, extractEntry, listArchive } from '../src/modules/jam/game-archive.js';
import { buildZip, GAME_FILES, type ZipEntry } from './support/zip.js';

const rejects = (entries: ZipEntry[], pattern: RegExp, options?: Parameters<typeof buildZip>[1]) =>
  expect(() => listArchive(buildZip(entries, options))).toThrowError(
    expect.objectContaining({ name: 'ArchiveError', message: expect.stringMatching(pattern) }),
  );

describe('oyun zip’i: dizin denetimi', () => {
  it('geçerli zip: kökte index.html, dosyalar bütün ve doğru açılır', async () => {
    const zip = buildZip(GAME_FILES);
    const listing = listArchive(zip);
    expect(listing.entries.map((entry) => entry.path).sort()).toEqual(
      ['index.html', 'js/oyun.js', 'sprite.png', 'stil.css', 'veri.bin'].sort(),
    );
    const script = listing.entries.find((entry) => entry.path === 'js/oyun.js')!;
    expect((await extractEntry(zip, script)).toString()).toBe('document.title = "çalıştı";');
    const stored = buildZip([{ name: 'index.html', data: 'x', method: 0 }]);
    const [only] = listArchive(stored).entries;
    expect((await extractEntry(stored, only!)).toString()).toBe('x');
  });

  it('tek üst klasörün içindeki oyun kabul edilir ve klasör atılır; çöp kayıtlar atlanır', () => {
    const wrapped = GAME_FILES.map((entry) => ({ ...entry, name: `oyunum/${entry.name}` }));
    const listing = listArchive(
      buildZip([
        { name: 'oyunum/', data: '' },
        ...wrapped,
        { name: '__MACOSX/oyunum/._index.html', data: 'x' },
        { name: 'oyunum/.DS_Store', data: 'x' },
      ]),
    );
    expect(listing.strippedRoot).toBe('oyunum');
    expect(listing.entries.map((entry) => entry.path)).toContain('index.html');
    expect(listing.entries).toHaveLength(GAME_FILES.length);
  });

  it('index.html yoksa ya da iki üst klasörün altındaysa reddedilir', () => {
    rejects([{ name: 'oyun.html', data: 'x' }], /index\.html bulunamadı/);
    rejects(
      [
        { name: 'a/index.html', data: 'x' },
        { name: 'b/x.js', data: 'x' },
      ],
      /index\.html bulunamadı/,
    );
    rejects([{ name: 'a/b/index.html', data: 'x' }], /index\.html bulunamadı/);
    rejects([{ name: 'Index.HTML', data: 'x' }], /index\.html bulunamadı/);
  });

  it('kabul testi 23, zip-slip: ../, mutlak yol, sürücü harfi ve ters bölülü yol reddedilir', () => {
    for (const name of [
      '../kacis.html',
      'js/../../kacis.js',
      '/etc/passwd',
      'C:/Windows/x.dll',
      'js\\..\\kacis.js',
      '..\\kacis.js',
      'a//b.js',
      './index2.html',
    ]) {
      rejects([...GAME_FILES, { name, data: 'x' }], /kaçış|Mutlak yol|ters bölü/);
    }
  });

  it('sembolik bağ ve düz olmayan dosya türleri reddedilir', () => {
    rejects([...GAME_FILES, { name: 'bag', data: '/etc/passwd', unixMode: 0o120777 }], /Sembolik bağ/);
    rejects([...GAME_FILES, { name: 'aygit', data: '', unixMode: 0o020666 }], /Düz dosya olmayan/);
    // Düz dosya kipiyle yazılmış kayıt sorun çıkarmaz.
    expect(() =>
      listArchive(buildZip([...GAME_FILES, { name: 'duz.txt', data: 'x', unixMode: 0o100644 }])),
    ).not.toThrow();
  });

  it('parolalı zip, kontrol karakteri, aynı yolun iki kez geçmesi ve dosya-klasör çakışması reddedilir', () => {
    rejects([{ name: 'index.html', data: 'x', encrypted: true }], /Parolalı/);
    rejects([...GAME_FILES, { name: 'a\nb.js', data: 'x' }], /kontrol karakteri/);
    rejects([...GAME_FILES, { name: 'INDEX.html', data: 'x' }], /iki kez/);
    rejects([...GAME_FILES, { name: 'js', data: 'x' }], /aynı adı/);
  });

  it('zip bombası: dosya sayısı, tek dosya, toplam boyut ve sıkıştırma oranı sınırı', () => {
    const many = Array.from({ length: ARCHIVE_LIMITS.maxEntries + 1 }, (_, index) => ({
      name: `d/${index}.txt`,
      data: '',
    }));
    rejects([...GAME_FILES, ...many], /en fazla 1500 kayıt/);
    // Başlıkta çok büyük boyut bildiren küçük zip: hiçbir şey açılmadan, sınırlara takılır.
    rejects(
      [...GAME_FILES, { name: 'dev.bin', data: 'x', declaredSize: 129 * 1024 * 1024 }],
      /Tek bir dosya en fazla/,
    );
    rejects(
      [
        ...GAME_FILES,
        { name: 'a.bin', data: 'x', declaredSize: 100 * 1024 * 1024 },
        { name: 'b.bin', data: 'x', declaredSize: 100 * 1024 * 1024 },
        { name: 'c.bin', data: 'x', declaredSize: 100 * 1024 * 1024 },
      ],
      /Açılmış oyun en fazla 250 MB/,
    );
    rejects([...GAME_FILES, { name: 'oran.bin', data: 'x', declaredSize: 60 * 1024 * 1024 }], /zip bombası/);
  });

  it('bozuk zip: sahte dizin sonu, kısa dosya, ZIP64', () => {
    expect(() => listArchive(Buffer.from('bu bir zip değil, düz yazı'))).toThrowError(ArchiveError);
    expect(() => listArchive(Buffer.alloc(10))).toThrowError(ArchiveError);
    // Yorumun içine gömülmüş sahte "dizin sonu" kaydı: gerçek dizin okunur, sahtesi değil.
    const forged = Buffer.concat([Buffer.from('PK\x05\x06'), Buffer.alloc(18)]).toString('latin1');
    const withForgery = listArchive(buildZip(GAME_FILES, { comment: forged }));
    expect(withForgery.entries).toHaveLength(GAME_FILES.length);
    const zip = buildZip(GAME_FILES);
    zip.writeUInt16LE(0xffff, zip.length - 22 + 8);
    zip.writeUInt16LE(0xffff, zip.length - 22 + 10);
    expect(() => listArchive(zip)).toThrowError(/ZIP64/);
  });
});

describe('oyun zip’i: dosyaları açma', () => {
  it('başlıkta gerçek boyuttan küçük boyut bildiren dosya açılırken durdurulur', async () => {
    const zip = buildZip([
      { name: 'index.html', data: 'x' },
      { name: 'yalan.bin', data: Buffer.alloc(100_000, 1), declaredSize: 10 },
    ]);
    const listing = listArchive(zip);
    const liar = listing.entries.find((entry) => entry.path === 'yalan.bin')!;
    await expect(extractEntry(zip, liar)).rejects.toThrowError(/bildirilen boyuttan büyük|bozuk/);
  });

  it('başlıkta gerçek boyuttan büyük boyut bildiren dosya ve bozuk içerik reddedilir', async () => {
    const lying = buildZip([
      { name: 'index.html', data: 'x' },
      { name: 'a.bin', data: 'abc', declaredSize: 1000 },
    ]);
    const entry = listArchive(lying).entries.find((item) => item.path === 'a.bin')!;
    await expect(extractEntry(lying, entry)).rejects.toThrowError(/bozuk/);

    const zip = buildZip([{ name: 'index.html', data: 'merhaba dünya', method: 0 }]);
    const [stored] = listArchive(zip).entries;
    zip[stored!.dataOffset] = zip[stored!.dataOffset]! ^ 0xff; // bir bayt bozulur: sağlama toplamı tutmaz
    await expect(extractEntry(zip, stored!)).rejects.toThrowError(/sağlama toplamı/);
  });
});
