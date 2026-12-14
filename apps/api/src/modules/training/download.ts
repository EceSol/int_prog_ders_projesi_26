import type { Response } from 'express';

/** İndirilen dosya sayfa olarak açılmaz, betik çalıştıramaz, türü tahmin edilmez (dosya modülüyle aynı kural). */
export function protectDownload(response: Response) {
  response.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  response.setHeader('Cache-Control', 'private, no-store');
}

/** Türkçe karakterli ad için RFC 6266: ASCII yedeği + UTF-8 adı. */
export function attachment(name: string) {
  const ascii = name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}
