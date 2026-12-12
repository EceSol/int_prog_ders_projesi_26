import Link from 'next/link';
import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { getMe } from '@/lib/server-api';
import { SITE_NAME } from '@/lib/site';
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
        className="sr-only rounded-control bg-action font-semibold text-on-action focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-10 focus:px-4 focus:py-2"
      >
        İçeriğe geç
      </a>
      <header className="bg-loom text-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-1 px-5 py-3 sm:px-8">
          <Link
            href="/panel"
            className="mr-auto font-bold outline-offset-4 focus-visible:outline-knot-yellow"
          >
            {SITE_NAME}
          </Link>
          {me.isAdmin && (
            <Link
              href="/panel/yonetim"
              className="font-semibold outline-offset-4 focus-visible:outline-knot-yellow"
            >
              Yönetim
            </Link>
          )}
          <span className="max-w-56 truncate text-knot-mist">{me.name}</span>
          <SignOutButton />
        </div>
      </header>
      <main id="icerik" className="mx-auto max-w-6xl px-5 py-10 sm:px-8">
        {children}
      </main>
    </>
  );
}
