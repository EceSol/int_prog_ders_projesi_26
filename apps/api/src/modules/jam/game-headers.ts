import type { NextFunction, Request, Response } from 'express';

/**
 * Oyun yolundaki HER yanıtın başlıkları (hata yanıtları dahil), kabul testi 23:
 * - `Content-Security-Policy: sandbox allow-scripts`: oyun kimliksiz, yabancı bir kaynak sayılır (allow-same-origin
 *   YOK). Sitenin çerezine, oturumuna ve depolamasına erişemez; adres doğrudan açılsa da (iframe olmadan) kısıt sürer.
 * - `X-Content-Type-Options: nosniff`: tarayıcı içerik türünü tahmin etmez.
 * - `Cross-Origin-Resource-Policy: cross-origin`: sandbox'taki oyun "null" kaynaklıdır; kendi dosyalarını (betik, görsel)
 *   yükleyebilmesi için gerekir. Yanıtlar zaten herkese açık yayımlanmış oyun dosyalarıdır.
 * - `Referrer-Policy: no-referrer`: oyun, kendisini açan sayfanın adresini öğrenmez.
 * Bu başlıklar ara katmanda eklenir: hız sınırı, doğrulama ya da hata süzgeci gibi başka bir katmandan dönen
 * yanıt da aynı başlıkları taşır.
 */
export function applyGameHeaders(response: Response) {
  response.setHeader('Content-Security-Policy', 'sandbox allow-scripts');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  response.setHeader('Referrer-Policy', 'no-referrer');
}

export function gameHeadersMiddleware(_request: Request, response: Response, next: NextFunction) {
  applyGameHeaders(response);
  next();
}

/** Oyun dosyalarının adresi (genel önek hariç). Web tarafı aynı yolu /oyunlar olarak dışarı açar. */
export const GAME_PLAY_PATH = '/api/oyunlar';
