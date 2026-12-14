/** Oyunun yolu: "/" ayraçlı, kaçış içermeyen göreli yol. */
const MAX_PATH = 240;

/**
 * Oyun adresindeki yolu denetler. Yol hiçbir zaman dosya sistemine çevrilmez (dosyalar veritabanındaki yolla
 * aranır), yine de kaçış girişimi "geçersiz" sayılır. Boş yol oyunun giriş sayfasıdır. Geçersizse null.
 */
export function parsePlayPath(raw: string | string[] | undefined): string | null {
  const joined = Array.isArray(raw) ? raw.join('/') : (raw ?? '');
  const path = joined === '' ? 'index.html' : joined;
  if (path.length > MAX_PATH) return null;
  // eslint-disable-next-line no-control-regex -- kontrol karakterlerini aramak amaçlı
  if (/[\u0000-\u001f\u007f\\]/.test(path)) return null;
  if (path.startsWith('/') || /^[a-zA-Z]:/.test(path)) return null;
  for (const segment of path.split('/')) {
    if (segment === '' || segment === '.' || segment === '..') return null;
  }
  return path;
}

const TYPES: Record<string, string> = {
  html: 'text/html; charset=utf-8',
  htm: 'text/html; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  mjs: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8',
  json: 'application/json; charset=utf-8',
  txt: 'text/plain; charset=utf-8',
  xml: 'application/xml; charset=utf-8',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  svg: 'image/svg+xml',
  ico: 'image/x-icon',
  mp3: 'audio/mpeg',
  ogg: 'audio/ogg',
  wav: 'audio/wav',
  mp4: 'video/mp4',
  webm: 'video/webm',
  wasm: 'application/wasm',
  woff: 'font/woff',
  woff2: 'font/woff2',
  ttf: 'font/ttf',
  otf: 'font/otf',
};

/** İçerik türü yalnızca uzantıdan gelir (içeriğe bakılmaz); bilinmeyen uzantı "ikili veri"dir. */
export function contentTypeOf(path: string): string {
  const name = path.split('/').pop() ?? '';
  const dot = name.lastIndexOf('.');
  const extension = dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
  return TYPES[extension] ?? 'application/octet-stream';
}
