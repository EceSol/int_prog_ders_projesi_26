/**
 * Devre kesici: dış servis art arda hata verince bir süre hiç istek atılmaz.
 * Süre dolunca tek bir deneme isteğine izin verilir; başarılıysa devre kapanır, başarısızsa süre yeniden başlar.
 *
 * Her izin bir "geçiş" (pass) döndürür ve sonuç o geçişle bildirilir. Geçiş, isteğin hangi devre döneminde
 * başladığını taşır: devre açılmadan önce başlamış geç bir istek sonradan başarıyla bitse bile devreyi kapatamaz
 * ve sayacı sıfırlayamaz; yalnızca süre dolunca verilen deneme isteği devreyi kapatabilir.
 */
export interface BreakerPass {
  /** İsteğin başladığı devre dönemi; devre her açıldığında ve kapandığında ilerler. */
  readonly epoch: number;
  /** Süre dolduktan sonra verilen tek deneme isteği mi. */
  readonly probe: boolean;
}

export class CircuitBreaker {
  private failures = 0;
  private openUntil = 0;
  private probing = false;
  private epoch = 0;

  constructor(
    private readonly options: { threshold: number; openMs: number },
    private readonly now: () => number = Date.now,
  ) {}

  /** İstek atılabilir mi? Geçiş dönerse sonuç success(geçiş) ya da failure(geçiş) ile bildirilmek zorundadır. */
  allow(): BreakerPass | null {
    if (this.failures < this.options.threshold) return { epoch: this.epoch, probe: false };
    if (this.now() < this.openUntil || this.probing) return null;
    this.probing = true;
    return { epoch: this.epoch, probe: true };
  }

  success(pass: BreakerPass) {
    if (pass.epoch !== this.epoch) return; // devre arada açıldı: eski isteğin başarısı hiçbir şeyi değiştirmez
    if (pass.probe) {
      this.failures = 0;
      this.openUntil = 0;
      this.probing = false;
      this.epoch += 1;
      return;
    }
    this.failures = 0;
  }

  failure(pass: BreakerPass) {
    if (pass.epoch !== this.epoch) return; // devre zaten açıldı; eski isteğin hatası süreyi uzatmaz
    if (pass.probe) {
      this.probing = false;
      this.failures += 1;
      this.openUntil = this.now() + this.options.openMs;
      return;
    }
    this.failures += 1;
    if (this.failures >= this.options.threshold) {
      this.openUntil = this.now() + this.options.openMs;
      this.epoch += 1;
    }
  }
}
