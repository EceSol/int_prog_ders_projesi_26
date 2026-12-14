import { Inject, Injectable } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { ENV, type Env } from '../../config/env.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export interface ParsedQrToken {
  eventId: string;
  sessionId: string;
  /** Zaman penceresinin sıra numarası: floor(unix saniye ÷ pencere süresi). */
  window: number;
  signature: Buffer;
}

/**
 * Yoklama QR jetonu: `v1.<etkinlik>.<oturum>.<pencere>.<imza>`. İmza HMAC-SHA256'dır; anahtar AUTH_SECRET'tan
 * "attendance-qr" alan ayrımıyla türetilir (oturum çerezi gibi başka bir şeyin imzası bu jetona uymaz).
 * Jeton okuma izni vermez, yalnızca "bu oturumun QR'ı bu pencerede ekranda gösterildi" der; kimin okuttuğu
 * oturumdan, katılımcılık kaydından ve sunucu saatinden anlaşılır. Süre kararı burada değil serviste, veritabanı saatiyle verilir.
 */
@Injectable()
export class QrTokenService {
  private readonly key: Buffer;

  constructor(@Inject(ENV) env: Env) {
    this.key = createHmac('sha256', env.AUTH_SECRET).update('attendance-qr').digest();
  }

  windowOf(nowMs: number, rotationSeconds: number): number {
    return Math.floor(nowMs / 1000 / rotationSeconds);
  }

  issue(eventId: string, sessionId: string, window: number): string {
    return `v1.${eventId}.${sessionId}.${window}.${this.sign(eventId, sessionId, window).toString('base64url')}`;
  }

  /** Biçimi çözer; imzayı denetlemez. Bozuk biçim undefined döner. */
  parse(token: string): ParsedQrToken | undefined {
    const parts = token.split('.');
    if (parts.length !== 5 || parts[0] !== 'v1') return undefined;
    const [, eventId, sessionId, window, signature] = parts as [string, string, string, string, string];
    if (!UUID.test(eventId) || !UUID.test(sessionId) || !/^\d{1,12}$/.test(window)) return undefined;
    if (!/^[A-Za-z0-9_-]{43}$/.test(signature)) return undefined;
    return { eventId, sessionId, window: Number(window), signature: Buffer.from(signature, 'base64url') };
  }

  /** İmza sabit zamanlı karşılaştırılır: karşılaştırma süresinden imza tahmin edilemez. */
  verify(parsed: ParsedQrToken): boolean {
    const expected = this.sign(parsed.eventId, parsed.sessionId, parsed.window);
    return parsed.signature.length === expected.length && timingSafeEqual(parsed.signature, expected);
  }

  private sign(eventId: string, sessionId: string, window: number): Buffer {
    return createHmac('sha256', this.key).update(`${eventId}.${sessionId}.${window}`).digest();
  }
}
