import type { Metadata } from 'next';
import Link from 'next/link';
import { textLink } from '@/components/ui';
import { RequestResetForm } from './request-reset-form';

export const metadata: Metadata = { title: 'Parolamı unuttum' };

export default function ForgotPasswordPage() {
  return (
    <>
      <h1 className="text-4xl font-bold tracking-tight">Parolamı unuttum</h1>
      <p className="mt-3 text-ink-soft">
        Hesabının e-postasını yaz, yeni parola belirleme bağlantısı gönderelim.
      </p>
      <RequestResetForm />
      <p className="mt-6">
        <Link href="/giris" className={textLink}>
          Girişe dön
        </Link>
      </p>
    </>
  );
}
