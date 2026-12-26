import { type NextRequest, NextResponse } from 'next/server';

const isDev = process.env.NODE_ENV === 'development';

/**
 * Her sayfaya o isteğe özel bir nonce'la içerik güvenlik politikası (CSP) ekler: sayfaya bir şekilde
 * sızan betik nonce'u bilemeyeceği için çalışmaz. Yetki kontrolü burada değil, API'dedir.
 */
export function proxy(request: NextRequest) {
  const nonce = Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString('base64');
  const policy = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ''}`,
    // Geliştirme sunucusu stilleri nonce'suz ekler.
    `style-src 'self' ${isDev ? "'unsafe-inline'" : `'nonce-${nonce}'`}`,
    "img-src 'self' data: blob:",
    "font-src 'self'",
    "connect-src 'self'",
    // Oyun, oyun sayfasındaki iframe'de açılır. Sayfa içi geçişte ilk açılan sayfanın politikası sürdüğü için izin
    // yalnızca oyun sayfasına verilemez. Sitenin kendi sayfaları frame-ancestors 'none' ile gelir; çerçevede
    // açılabilen tek şey oyunlardır, onlar da kendi yanıt başlığıyla (CSP sandbox) yalıtılır.
    "frame-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');

  const headers = new Headers(request.headers);
  headers.set('x-nonce', nonce);
  headers.set('content-security-policy', policy);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set('content-security-policy', policy);
  return response;
}

export const config = {
  // /oyunlar/ (oyun dosyaları) dışarıda kalır: o yanıtların başlıklarını API verir (CSP sandbox), buradaki
  // nonce'lu politika onların üstüne yazılmaz.
  matcher: ['/((?!api/|oyunlar/|_next/static|_next/image|favicon.ico|icon.svg).*)'],
};
