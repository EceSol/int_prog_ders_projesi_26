import { headers } from 'next/headers';

/** proxy.ts'nin bu isteğe verdiği CSP nonce'u. Sayfaya konan <style nonce> bu değerle çalışır. */
export async function getNonce() {
  return (await headers()).get('x-nonce') ?? undefined;
}

/**
 * Bu sayfa, <Link> ile yapılan istemci geçişinin rota verisi isteği için mi üretiliyor?
 *
 * Öyleyse sayfaya <style nonce> konmaz: o isteğin nonce'u tarayıcıdaki belgenin CSP'siyle uyuşmaz, stil
 * reddedilir ve konsola CSP hatası düşer. Tema bu durumda tarayıcıda CSSOM ile uygulanır (bkz. useThemeVariables).
 * İlk yükleme (tam sayfa isteği) bu başlığı taşımaz; <style nonce> orada ilk boyamayı verir.
 */
export async function isClientNavigation() {
  return (await headers()).get('rsc') === '1';
}
