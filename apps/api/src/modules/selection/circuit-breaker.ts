/**
 * Devre kesici: dış servis art arda hata verince bir süre hiç istek atılmaz.
 * Süre dolunca tek bir deneme isteğine izin verilir; başarılıysa devre kapanır, başarısızsa süre yeniden başlar.
 */
export class CircuitBreaker {
  private failures = 0;
  private openUntil = 0;
  private probing = false;

  constructor(
    private readonly options: { threshold: number; openMs: number },
    private readonly now: () => number = Date.now,
  ) {}

  /** İstek atılabilir mi? true dönen çağrı, sonucunu success() ya da failure() ile bildirmek zorundadır. */
  allow(): boolean {
    if (this.failures < this.options.threshold) return true;
    if (this.now() < this.openUntil || this.probing) return false;
    this.probing = true;
    return true;
  }

  success() {
    this.failures = 0;
    this.openUntil = 0;
    this.probing = false;
  }

  failure() {
    this.failures += 1;
    this.probing = false;
    if (this.failures >= this.options.threshold) this.openUntil = this.now() + this.options.openMs;
  }
}
