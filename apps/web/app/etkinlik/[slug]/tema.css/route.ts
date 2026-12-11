import { getPublicSite } from '@/lib/server-api';
import { safeTokens, themeCss } from '@/lib/theme';

/**
 * Etkinlik temasının stil dosyası. Tema satır içi <style> yerine buradan gelir: CSP "style-src 'self'" aynı
 * siteden gelen stil dosyasına izin verir, nonce gerekmez. Böylece <Link> ile istemci geçişinde de çalışır
 * (geçişte gelen satır içi <style>'ın nonce'u belgeninkiyle uyuşmaz ve reddedilir).
 * Adresteki ?s= değeri içeriğin özetidir: tema değişince adres de değişir, eski önbellek kullanılmaz.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const site = await getPublicSite((await params).slug);
  if (!site)
    return new Response('/* bulunamadı */', { status: 404, headers: { 'content-type': 'text/css' } });
  // Tema veritabanından gelir: bozuksa varsayılana düşülür, CSS'e ham değer girmez.
  return new Response(themeCss(safeTokens(site.theme), '#site-theme'), {
    headers: { 'content-type': 'text/css; charset=utf-8', 'cache-control': 'public, max-age=300' },
  });
}
