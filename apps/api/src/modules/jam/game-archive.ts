import { crc32, inflateRaw } from 'node:zlib';
import { promisify } from 'node:util';

const inflate = promisify(inflateRaw);

const MB = 1024 * 1024;

/**
 * HTML5 oyun zip'inin sınırları. Zip bombasına (küçük dosya, devasa açılmış boyut) ve zip-slip'e karşı:
 * - dosya sayısı, tek dosya ve toplam açılmış boyut sınırlıdır;
 * - toplam açılmış boyut zip'in kendi boyutunun en fazla `maxRatio` katı olabilir;
 * - başlıkta bildirilen boyut güvenilmez: açılırken gerçek boyut bildirilenden büyük çıkarsa açma durur.
 */
export const ARCHIVE_LIMITS = {
  maxEntries: 1500,
  maxEntryBytes: 128 * MB,
  maxTotalBytes: 250 * MB,
  maxRatio: 100,
  maxPathLength: 240,
  maxDepth: 12,
} as const;
export type ArchiveLimits = { -readonly [Key in keyof typeof ARCHIVE_LIMITS]: number };

/** Zip kabul edilmedi. Mesaj takıma olduğu gibi gösterilir, bu yüzden Türkçe ve anlaşılırdır. */
export class ArchiveError extends Error {
  override name = 'ArchiveError';
}

export interface ArchiveEntry {
  /** Kök klasörü atılmış, "/" ayraçlı yol. */
  path: string;
  method: 0 | 8;
  crc: number;
  compressedSize: number;
  size: number;
  /** Sıkıştırılmış verinin zip içindeki başlangıcı. */
  dataOffset: number;
}

export interface ArchiveListing {
  entries: ArchiveEntry[];
  totalBytes: number;
  /** Kök klasör atıldıysa adı. */
  strippedRoot: string | null;
}

const EOCD = 0x06054b50;
const ZIP64_LOCATOR = 0x07064b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;
const MAX_COMMENT = 0xffff;

const reject = (message: string): never => {
  throw new ArchiveError(message);
};

const utf8 = new TextDecoder('utf-8', { fatal: true });

/** Dosya adı: UTF-8 olmalı (eski kod sayfalı adlar sunucuda yanlış okunur, oyun dosyasını bulamaz). */
function decodeName(raw: Buffer): string {
  try {
    return utf8.decode(raw);
  } catch {
    return reject(
      'Dosya adları UTF-8 olmalı. Adlarda Türkçe harf varsa zip’i UTF-8 destekleyen bir araçla yeniden oluştur.',
    );
  }
}

/**
 * Zip içindeki yolun güvenli olup olmadığına karar verir. Yol hiçbir zaman diske ya da dosya sistemine çevrilmez
 * (dosyalar rastgele anahtarlarla saklanır), yine de kaçış girişimi olan zip baştan reddedilir.
 */
function checkName(name: string): void {
  if (name === '') reject('Zip içinde adsız bir kayıt var.');
  if (name.length > ARCHIVE_LIMITS.maxPathLength) reject(`Yol çok uzun: ${name.slice(0, 60)}…`);
  // eslint-disable-next-line no-control-regex -- kontrol karakterlerini aramak amaçlı
  if (/[\u0000-\u001f\u007f]/.test(name)) reject('Dosya adında kontrol karakteri var.');
  if (name.includes('\\'))
    reject(`Yolda ters bölü (\\) var: ${name.slice(0, 60)}. Yollar “/” ile ayrılmalı.`);
  if (name.startsWith('/') || /^[a-zA-Z]:/.test(name))
    reject(`Mutlak yol kabul edilmez: ${name.slice(0, 60)}`);
  const segments = name.endsWith('/') ? name.slice(0, -1).split('/') : name.split('/');
  for (const segment of segments) {
    if (segment === '' || segment === '.' || segment === '..') {
      reject(`Yol kaçışı kabul edilmez: ${name.slice(0, 60)}`);
    }
  }
  if (segments.length > ARCHIVE_LIMITS.maxDepth) reject(`Klasörler çok iç içe: ${name.slice(0, 60)}`);
}

/** macOS ve Windows'un kendiliğinden eklediği çöp kayıtlar: sessizce atlanır. */
function isJunk(name: string): boolean {
  const segments = name.split('/');
  return segments[0] === '__MACOSX' || segments.at(-1) === '.DS_Store' || segments.at(-1) === 'Thumbs.db';
}

function findEndOfDirectory(zip: Buffer): number {
  const lowest = Math.max(0, zip.length - 22 - MAX_COMMENT);
  for (let position = zip.length - 22; position >= lowest; position--) {
    if (zip.readUInt32LE(position) !== EOCD) continue;
    // Bu imza gerçekten sondaki kayıt mı? Yorum uzunluğu dosyanın sonuna tam oturmalı ve dizin tam bu kaydın
    // önünde bitmeli. Yorumun içine gömülmüş sahte bir imza ikisini birden tutturamaz; ayrıştırıcıyı yanıltamaz.
    const fits = position + 22 + zip.readUInt16LE(position + 20) === zip.length;
    const directoryEnd = zip.readUInt32LE(position + 12) + zip.readUInt32LE(position + 16);
    if (fits && directoryEnd === position) return position;
  }
  return reject('Bu dosya geçerli bir zip değil.');
}

/**
 * Zip'in dizinini okur ve bütün kuralları denetler; hiçbir şey açmaz. Kural dışı bir şey varsa ArchiveError fırlatır.
 * Çıktıdaki yollar kök klasörü atılmış, kökte index.html olduğu doğrulanmış yollardır.
 */
export function listArchive(zip: Buffer, limits: ArchiveLimits = { ...ARCHIVE_LIMITS }): ArchiveListing {
  if (zip.length < 22) reject('Bu dosya geçerli bir zip değil.');
  const end = findEndOfDirectory(zip);
  const disk = zip.readUInt16LE(end + 4);
  const directoryDisk = zip.readUInt16LE(end + 6);
  const onDisk = zip.readUInt16LE(end + 8);
  const total = zip.readUInt16LE(end + 10);
  const directorySize = zip.readUInt32LE(end + 12);
  const directoryOffset = zip.readUInt32LE(end + 16);
  if (disk !== 0 || directoryDisk !== 0 || onDisk !== total) reject('Parçalı zip kabul edilmez.');
  if (
    total === 0xffff ||
    directorySize === 0xffffffff ||
    directoryOffset === 0xffffffff ||
    (end >= 20 && zip.readUInt32LE(end - 20) === ZIP64_LOCATOR)
  ) {
    reject('ZIP64 biçimi desteklenmiyor. Daha küçük bir zip oluştur.');
  }
  if (total === 0) reject('Zip boş.');
  if (total > limits.maxEntries) reject(`Zip’te en fazla ${limits.maxEntries} kayıt olabilir.`);
  if (directoryOffset + directorySize > end) reject('Zip’in dizini bozuk.');

  interface Raw {
    name: string;
    method: 0 | 8;
    crc: number;
    compressedSize: number;
    size: number;
    localOffset: number;
    directory: boolean;
  }
  const raws: Raw[] = [];
  const seen = new Set<string>();
  let position = directoryOffset;
  for (let index = 0; index < total; index++) {
    if (position + 46 > end || zip.readUInt32LE(position) !== CENTRAL) reject('Zip’in dizini bozuk.');
    const madeBy = zip.readUInt16LE(position + 4);
    const flags = zip.readUInt16LE(position + 8);
    const method = zip.readUInt16LE(position + 10);
    const crc = zip.readUInt32LE(position + 16);
    const compressedSize = zip.readUInt32LE(position + 20);
    const size = zip.readUInt32LE(position + 24);
    const nameLength = zip.readUInt16LE(position + 28);
    const extraLength = zip.readUInt16LE(position + 30);
    const commentLength = zip.readUInt16LE(position + 32);
    const externalAttributes = zip.readUInt32LE(position + 38);
    const localOffset = zip.readUInt32LE(position + 42);
    const next = position + 46 + nameLength + extraLength + commentLength;
    if (next > end) reject('Zip’in dizini bozuk.');
    const name = decodeName(zip.subarray(position + 46, position + 46 + nameLength));
    position = next;

    if (flags & 0x1 || flags & 0x40) reject('Parolalı (şifreli) zip kabul edilmez.');
    if (compressedSize === 0xffffffff || size === 0xffffffff || localOffset === 0xffffffff) {
      reject('ZIP64 biçimi desteklenmiyor. Daha küçük bir zip oluştur.');
    }
    checkName(name);
    const directory = name.endsWith('/');
    // Unix'te yapılmış zip'lerde dosya türü üst 16 bitte durur: yalnızca düz dosya ve klasör kabul edilir.
    // Sembolik bağ, aygıt ve boru dosyaları oyunun dışına işaret edebilir.
    if (madeBy >> 8 === 3) {
      const type = (externalAttributes >>> 16) & 0xf000;
      if (type !== 0 && type !== 0x8000 && type !== 0x4000) {
        reject(
          type === 0xa000
            ? `Sembolik bağ kabul edilmez: ${name.slice(0, 60)}`
            : `Düz dosya olmayan kayıt kabul edilmez: ${name.slice(0, 60)}`,
        );
      }
    }
    if (isJunk(name)) continue;
    if (method !== 0 && method !== 8) reject(`Desteklenmeyen sıkıştırma yöntemi: ${name.slice(0, 60)}`);
    if (directory && size !== 0) reject('Klasör kaydının boyutu sıfır olmalı.');
    if (method === 0 && compressedSize !== size) reject(`Zip’in dizini bozuk: ${name.slice(0, 60)}`);
    if (size > limits.maxEntryBytes) {
      reject(
        `Tek bir dosya en fazla ${Math.round(limits.maxEntryBytes / MB)} MB olabilir: ${name.slice(0, 60)}`,
      );
    }
    // Aynı dosya iki kez (büyük/küçük harf farkıyla da) olamaz: hangisinin oynanacağı belirsiz kalırdı.
    const key = name.replace(/\/$/, '').toLowerCase();
    if (seen.has(key)) reject(`Aynı yol iki kez geçiyor: ${name.slice(0, 60)}`);
    seen.add(key);
    raws.push({ name, method: method as 0 | 8, crc, compressedSize, size, localOffset, directory });
  }

  const files = raws.filter((raw) => !raw.directory);
  if (files.length === 0) reject('Zip’te dosya yok.');
  // Bir dosyanın adı başka bir yolun klasörü olamaz ("a" dosyası ve "a/b" birlikte).
  const names = new Set(files.map((raw) => raw.name));
  for (const { name } of files) {
    const parts = name.split('/');
    for (let length = 1; length < parts.length; length++) {
      if (names.has(parts.slice(0, length).join('/')))
        reject(`Dosya ile klasör aynı adı taşıyor: ${name.slice(0, 60)}`);
    }
  }

  const totalBytes = files.reduce((sum, raw) => sum + raw.size, 0);
  if (totalBytes > limits.maxTotalBytes) {
    reject(`Açılmış oyun en fazla ${Math.round(limits.maxTotalBytes / MB)} MB olabilir.`);
  }
  if (totalBytes > zip.length * limits.maxRatio) {
    reject('Sıkıştırma oranı olağandışı yüksek; zip bombası şüphesiyle reddedildi.');
  }

  // index.html kökte ya da tek bir üst klasörün içinde olmalı.
  let prefix = '';
  let strippedRoot: string | null = null;
  if (!names.has('index.html')) {
    const roots = new Set(files.map((raw) => raw.name.split('/')[0]));
    const [only] = [...roots];
    if (roots.size === 1 && only && names.has(`${only}/index.html`)) {
      prefix = `${only}/`;
      strippedRoot = only;
    } else {
      reject('index.html bulunamadı. Zip’in kökünde (ya da tek bir üst klasörde) index.html olmalı.');
    }
  }

  const entries = files.map((raw): ArchiveEntry => {
    // Yerel başlık: verinin gerçekte nerede başladığı. Veri dizinin içine taşamaz.
    const header = raw.localOffset;
    if (header + 30 > directoryOffset || zip.readUInt32LE(header) !== LOCAL) {
      reject(`Zip bozuk: ${raw.name.slice(0, 60)}`);
    }
    const dataOffset = header + 30 + zip.readUInt16LE(header + 26) + zip.readUInt16LE(header + 28);
    if (dataOffset + raw.compressedSize > directoryOffset) reject(`Zip bozuk: ${raw.name.slice(0, 60)}`);
    return {
      path: raw.name.slice(prefix.length),
      method: raw.method,
      crc: raw.crc,
      compressedSize: raw.compressedSize,
      size: raw.size,
      dataOffset,
    };
  });
  return { entries, totalBytes, strippedRoot };
}

/**
 * Bir dosyayı açar. Başlıktaki boyuta güvenilmez: çıktı bildirilen boyutu aşarsa açma durur (zip bombası),
 * boyut ya da CRC tutmazsa zip bozuktur.
 */
export async function extractEntry(zip: Buffer, entry: ArchiveEntry): Promise<Buffer> {
  const raw = zip.subarray(entry.dataOffset, entry.dataOffset + entry.compressedSize);
  let data: Buffer;
  if (entry.method === 0) {
    data = Buffer.from(raw);
  } else {
    try {
      data = await inflate(raw, { maxOutputLength: Math.max(entry.size, 1) });
    } catch {
      return reject(`Dosya açılamadı ya da bildirilen boyuttan büyük: ${entry.path.slice(0, 60)}`);
    }
  }
  if (data.length !== entry.size || crc32(data) !== entry.crc) {
    reject(`Dosya bozuk (boyut ya da sağlama toplamı tutmuyor): ${entry.path.slice(0, 60)}`);
  }
  return data;
}
