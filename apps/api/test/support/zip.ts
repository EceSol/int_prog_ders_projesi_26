import { crc32, deflateRawSync } from 'node:zlib';

export interface ZipEntry {
  name: string;
  data?: Buffer | string;
  /** 8: sıkıştırılmış (varsayılan), 0: sıkıştırmasız. */
  method?: 0 | 8;
  /** Başlıkta bildirilen açılmış boyut. Gerçekten farklı yazılırsa "yalan söyleyen zip" olur. */
  declaredSize?: number;
  /** Unix dosya kipi (örn. 0o120777: sembolik bağ). Verilmezse düz dosya gibi yazılır. */
  unixMode?: number;
  encrypted?: boolean;
}

/**
 * Testlerde kötü niyetli zip üretmek için küçük bir yazıcı: gerçek arşiv araçları "../" yolu ya da sembolik bağ
 * yazmayı reddeder, burada her şey elle yazılır.
 */
export function buildZip(entries: ZipEntry[], options: { comment?: string } = {}): Buffer {
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8');
    const data = Buffer.from(entry.data ?? '');
    const method = entry.method ?? 8;
    const packed = method === 8 ? deflateRawSync(data) : data;
    const size = entry.declaredSize ?? data.length;
    const flags = 0x0800 | (entry.encrypted ? 0x1 : 0);
    const crc = crc32(data);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(flags, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(size, 22);
    local.writeUInt16LE(name.length, 26);
    parts.push(local, name, packed);

    const header = Buffer.alloc(46);
    header.writeUInt32LE(0x02014b50, 0);
    header.writeUInt16LE(entry.unixMode === undefined ? 20 : (3 << 8) | 20, 4);
    header.writeUInt16LE(20, 6);
    header.writeUInt16LE(flags, 8);
    header.writeUInt16LE(method, 10);
    header.writeUInt32LE(crc, 16);
    header.writeUInt32LE(packed.length, 20);
    header.writeUInt32LE(size, 24);
    header.writeUInt16LE(name.length, 28);
    header.writeUInt32LE(entry.unixMode === undefined ? 0 : (entry.unixMode << 16) >>> 0, 38);
    header.writeUInt32LE(offset, 42);
    central.push(header, name);
    offset += local.length + name.length + packed.length;
  }
  const directory = Buffer.concat(central);
  const comment = Buffer.from(options.comment ?? '');
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(comment.length, 20);
  return Buffer.concat([...parts, directory, end, comment]);
}

/** Her oyunun ihtiyacı olan en küçük çalışan paket. */
export const GAME_FILES: ZipEntry[] = [
  { name: 'index.html', data: '<!doctype html><title>Oyun</title><script src="js/oyun.js"></script>' },
  { name: 'js/oyun.js', data: 'document.title = "çalıştı";' },
  { name: 'stil.css', data: 'body { margin: 0 }' },
  { name: 'veri.bin', data: Buffer.from([1, 2, 3, 4]) },
  { name: 'sprite.png', data: Buffer.from([0x89, 0x50, 0x4e, 0x47]) },
];
