import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { createReadStream } from 'node:fs';
import { chmod, mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Readable } from 'node:stream';
import { ENV, type Env } from '../../config/env.js';

/** Dosyaların durduğu yer. Bugün yerel disk; ileride nesne deposuna geçmek için tek değişecek sınıf. */
export abstract class FileStorage {
  abstract write(key: string, content: Buffer): Promise<void>;
  abstract read(key: string): Readable;
  abstract remove(key: string): Promise<void>;
}

/** Anahtar sunucunun ürettiği UUID'dir; kullanıcının verdiği ad diske hiç ulaşmaz (yol geçişi olmaz). */
const KEY = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

@Injectable()
export class LocalFileStorage extends FileStorage implements OnModuleInit {
  private readonly root: string;

  constructor(@Inject(ENV) env: Env) {
    super();
    this.root = path.resolve(env.STORAGE_DIR);
  }

  /**
   * Klasör ve dosyalar yalnızca sunucu kullanıcısına açıktır: sunucudaki başka bir hesap transkriptleri
   * yetki kontrolünü atlayıp okuyamaz. Windows'ta bu izinler NTFS ACL ile verilir (README, kurulum).
   */
  async onModuleInit() {
    const created = await mkdir(this.root, { recursive: true, mode: 0o700 });
    // Yöneticinin hazırladığı (bağlanmış) klasörün iznine dokunulmaz: başlangıç EPERM ile düşmesin.
    if (created && process.platform !== 'win32') await chmod(this.root, 0o700);
  }

  async write(key: string, content: Buffer) {
    const file = this.pathOf(key);
    try {
      await writeFile(file, content, { flag: 'wx', mode: 0o600 }); // Var olan dosyanın üzerine yazmaz.
    } catch (error) {
      // Disk dolarsa yarım kalan dosya silinir; zaten var olan (başkasının) dosyaya dokunulmaz.
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') await rm(file, { force: true });
      throw error;
    }
  }

  read(key: string): Readable {
    return createReadStream(this.pathOf(key));
  }

  async remove(key: string) {
    await rm(this.pathOf(key), { force: true });
  }

  private pathOf(key: string) {
    if (!KEY.test(key)) throw new Error('Geçersiz dosya anahtarı');
    return path.join(this.root, key);
  }
}
