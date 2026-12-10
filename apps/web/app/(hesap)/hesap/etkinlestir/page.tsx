import type { Metadata } from 'next';
import { SetPasswordForm } from '../set-password-form';

export const metadata: Metadata = { title: 'Hesabını etkinleştir' };

export default function ActivatePage() {
  return (
    <>
      <h1 className="text-4xl font-bold tracking-tight">Hesabını etkinleştir</h1>
      <SetPasswordForm
        endpoint="/account/activate"
        intro="Hesabın hazır. Parolanı belirleyince giriş yapabilirsin."
        submitLabel="Hesabımı etkinleştir"
        doneMessage="Hesabın etkin. Yeni parolanla giriş yapabilirsin."
        recovery="Yeni bağlantı için seni davet eden organizatöre yaz."
      />
    </>
  );
}
