import type { Metadata } from 'next';
import Link from 'next/link';
import { textLink } from '@/components/ui';
import { SetPasswordForm } from '../set-password-form';

export const metadata: Metadata = { title: 'Yeni parola belirle' };

export default function ResetPasswordPage() {
  return (
    <>
      <h1 className="text-4xl font-bold tracking-tight">Yeni parola belirle</h1>
      <SetPasswordForm
        endpoint="/account/password-reset/confirm"
        intro="Kaydettiğinde açık olan bütün cihazlardan çıkış yapılır."
        submitLabel="Parolamı kaydet"
        doneMessage="Parolan değişti. Yeni parolanla giriş yapabilirsin."
        recovery={
          <Link href="/hesap/parola-unuttum" className={textLink}>
            Yeni bağlantı iste
          </Link>
        }
      />
    </>
  );
}
