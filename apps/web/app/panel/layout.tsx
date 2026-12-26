import Link from 'next/link';
import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { getMe } from '@/lib/server-api';
import { NightBar } from '@/components/brand';
import { SignOutButton } from './sign-out-button';

export default async function PanelLayout({ children }: { children: ReactNode }) {
  // Yalnızca yönlendirme: veriyi koruyan bu satır değil, API'deki yetki kontrolüdür.
  const me = await getMe();
  // Başvuru bağlantısıyla açılan kısa oturum paneli açmaz; kişi hesabıyla giriş yapar.
  if (me?.scope !== 'full') redirect('/giris');

  return (
    <>
      <a
        href="#icerik"
        className="sr-only bg-action font-semibold text-on-action focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-10 focus:px-4 focus:py-2"
      >
        İçeriğe geç
      </a>
      <NightBar home="/panel" wide>
        {me.isAdmin && (
          <Link href="/panel/yonetim" className="font-semibold outline-offset-4 hover:text-turquoise">
            Yönetim
          </Link>
        )}
        <Link href="/panel/hesabim" className="font-semibold outline-offset-4 hover:text-turquoise">
          Hesabım
        </Link>
        <span className="max-w-56 truncate text-mist">{me.name}</span>
        <SignOutButton />
      </NightBar>
      <main id="icerik" tabIndex={-1} className="mx-auto max-w-6xl px-5 py-10 outline-none sm:px-8">
        {children}
      </main>
    </>
  );
}
