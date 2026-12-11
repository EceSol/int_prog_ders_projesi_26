import { getPublicTheme } from '@/lib/server-api';
import { themeStylesheet } from '@/lib/theme-stylesheet';

/**
 * Etkinlik temasının stil dosyası. Tema satır içi <style> yerine buradan gelir: CSP "style-src 'self'" aynı
 * siteden gelen stil dosyasına izin verir, nonce gerekmez. Böylece <Link> ile istemci geçişinde de çalışır
 * (geçişte gelen satır içi <style>'ın nonce'u belgeninkiyle uyuşmaz ve reddedilir).
 * Yalnızca tema istenir, bütün sayfa yeniden kurulmaz.
 * Adresteki ?s= değeri içeriğin özetidir: tema değişince adres de değişir, eski önbellek kullanılmaz. Sayfa
 * çizildikten sonra tema değiştiyse istenen özet artık sunulamaz; o zaman güncel tema önbelleğe alınmadan döner,
 * eski adresin altına başka bir temanın baytları yerleşmez.
 */
export async function GET(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const theme = await getPublicTheme((await params).slug);
  if (!theme)
    return new Response('/* bulunamadı */', { status: 404, headers: { 'content-type': 'text/css' } });
  const { css, version } = themeStylesheet(theme);
  const requested = new URL(request.url).searchParams.get('s');
  return new Response(css, {
    headers: {
      'content-type': 'text/css; charset=utf-8',
      'cache-control': requested === version ? 'public, max-age=300' : 'no-store',
    },
  });
}
