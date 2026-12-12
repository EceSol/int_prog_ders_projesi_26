import { Injectable } from '@nestjs/common';
import type { Tx } from '../../db/client.js';
import type { files } from '../../db/schema/index.js';
import type { UploadPurpose } from './file-rules.js';

export type ScannedFile = typeof files.$inferSelect;
type ScanHook = (tx: Tx, file: ScannedFile) => Promise<void>;

/**
 * Taramanın sonucu başka modülleri de ilgilendirir (örn. oyun zip'i temizse açılır, zararlıysa sürüm geçersiz olur).
 * Modül kendi yükleme amacı için kanca kaydeder; dosya modülü onları tanımak zorunda kalmaz. Kanca, dosyanın
 * durumunu değiştiren transaction'ın içinde çalışır: iş kuyruğa yazılırsa dosya durumu da değişmiştir, hata
 * verirse ikisi birlikte geri alınır.
 */
@Injectable()
export class FileHooks {
  private readonly clean = new Map<UploadPurpose, ScanHook>();
  private readonly rejected = new Map<UploadPurpose, ScanHook>();

  onClean(purpose: UploadPurpose, hook: ScanHook) {
    this.clean.set(purpose, hook);
  }

  onRejected(purpose: UploadPurpose, hook: ScanHook) {
    this.rejected.set(purpose, hook);
  }

  async runClean(tx: Tx, file: ScannedFile) {
    await this.clean.get(file.purpose as UploadPurpose)?.(tx, file);
  }

  async runRejected(tx: Tx, file: ScannedFile) {
    await this.rejected.get(file.purpose as UploadPurpose)?.(tx, file);
  }
}
