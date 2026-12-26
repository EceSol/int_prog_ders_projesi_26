import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { createReadStream } from 'node:fs';
import { access, chmod, mkdir, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Readable } from 'node:stream';
import { ENV, type Env } from '../../config/env.js';

/** Dosyaların durduğu yer. Bugün yerel disk; ileride nesne deposuna geçmek için tek değişecek sınıf. */
export abstract class FileStorage {
  abstract write(key: string, content: Buffer): Promise<void>;
  abstract read(key: string): Readable;
  abstract remove(key: string): Promise<void>;
  /** İçerik hâlâ depoda mı? Silinmesi gereken dosyanın silme işini yeniden kuyruğa koymadan önce bakılır. */
  abstract exists(key: string): Promise<boolean>;
}

/** Anahtar sunucunun ürettiği UUID'dir; kullanıcının verdiği ad diske hiç ulaşmaz (yol geçişi olmaz). */
const KEY = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

@Injectable()
export class LocalFileStorage extends FileStorage implements OnModuleInit {
  private readonly root: string;

  constructor(@Inject(ENV) env: Pick<Env, 'STORAGE_DIR'>) {
    super();
    this.root = path.resolve(env.STORAGE_DIR);
  }

  /**
   * Klasör ve dosyalar yalnızca sunucu kullanıcısına açıktır: sunucudaki başka bir hesap transkriptleri
   * yetki kontrolünü atlayıp okuyamaz. Windows'ta bu izinler NTFS ACL ile verilir (README, kurulum).
   */
  async onModuleInit() {
    const created = await mkdir(this.root, { recursive: true, mode: 0o700 });
    if (process.platform === 'win32') return;
    // Yöneticinin hazırladığı (bağlanmış) klasörün iznine dokunulmaz: başlangıç EPERM ile düşmesin.
    if (created) await chmod(this.root, 0o700);
    // Ama herkesin yazabildiği klasör kabul edilmez: başka bir hesap taranmış dosyanın yerine başkasını koyabilir.
    // Grup yazabilir (sunucu kullanıcısı o gruptaysa) kabul edilir.
    if ((await stat(this.root)).mode & 0o002) {
      throw new Error(
        `STORAGE_DIR (${this.root}) her kullanıcıya yazılabilir. İzinleri daraltın: chmod 700 ya da sunucu grubu için 770.`,
      );
    }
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

  async exists(key: string) {
    return access(this.pathOf(key)).then(
      () => true,
      () => false,
    );
  }

  private pathOf(key: string) {
    if (!KEY.test(key)) throw new Error('Geçersiz dosya anahtarı');
    return path.join(this.root, key);
  }
}
