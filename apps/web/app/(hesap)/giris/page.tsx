import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { textLink } from '@/components/ui';
import { safeNextPath } from '@/lib/next-path';
import { getMe } from '@/lib/server-api';
import { SignInForm } from './sign-in-form';

export const metadata: Metadata = { title: 'Giriş yap' };

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ sonra?: string | string[] }>;
}) {
  // ?sonra=/davet/… : girişten sonra kişi geldiği sayfaya döner. Yalnızca bu sitedeki bir yol kabul edilir.
  const next = safeNextPath((await searchParams).sonra);
  // Başvuru bağlantısıyla açılmış kısa oturum tam giriş sayılmaz: kişi burada hesabıyla giriş yapabilir.
  if ((await getMe())?.scope === 'full') redirect(next ?? '/panel');
  return (
    <>
      <h1 className="text-4xl font-bold tracking-tight">Giriş yap</h1>
      <p className="mt-3 text-ink-soft">
        {next?.startsWith('/davet/')
          ? 'Davetini yanıtlamak için hesabınla giriş yap. Parolanı henüz belirlemediysen davet e-postasındaki bağlantıyı kullan.'
          : 'Hesaplar davetle açılır. Davet aldıysan önce sana gelen bağlantıyla parolanı belirle.'}
      </p>
      <SignInForm next={next} />
      <p className="mt-6">
        <Link href="/hesap/parola-unuttum" className={textLink}>
          Parolamı unuttum
        </Link>
      </p>
    </>
  );
}
