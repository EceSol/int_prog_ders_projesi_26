import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { textLink } from '@/components/ui';
import { getMe } from '@/lib/server-api';
import { SignInForm } from './sign-in-form';

export const metadata: Metadata = { title: 'Giriş yap' };

export default async function SignInPage() {
  if (await getMe()) redirect('/panel');
  return (
    <>
      <h1 className="text-4xl font-bold tracking-tight">Giriş yap</h1>
      <p className="mt-3 text-ink-soft">
        Hesaplar davetle açılır. Davet aldıysan önce sana gelen bağlantıyla parolanı belirle.
      </p>
      <SignInForm />
      <p className="mt-6">
        <Link href="/hesap/parola-unuttum" className={textLink}>
          Parolamı unuttum
        </Link>
      </p>
    </>
  );
}
