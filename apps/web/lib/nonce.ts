import { headers } from 'next/headers';

/** proxy.ts'nin bu isteğe verdiği CSP nonce'u. Sayfaya konan <style nonce> bu değerle çalışır. */
export async function getNonce() {
  return (await headers()).get('x-nonce') ?? undefined;
}
