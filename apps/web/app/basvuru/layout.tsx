import Link from 'next/link';
import type { ReactNode } from 'react';
import { SignOutButton } from '@/app/panel/sign-out-button';
import { getMe } from '@/lib/server-api';
import { NightBar } from '@/components/brand';

/** Başvuru sayfalarının çerçevesi. Oturum açmak gerekmez: oturumsuz ziyaretçi bağlantı isteme formunu görür. */
export default async function ApplyLayout({ children }: { children: ReactNode }) {
  const me = await getMe();
  return (
    <>
      <a
        href="#icerik"
        className="sr-only bg-action font-semibold text-on-action focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-10 focus:px-4 focus:py-2"
      >
        İçeriğe geç
      </a>
      <NightBar home="/">
        {me && (
          <>
            <Link href="/basvuru" className="font-semibold outline-offset-4 hover:text-turquoise">
              Başvurularım
            </Link>
            <span className="max-w-56 truncate text-mist">{me.email}</span>
            <SignOutButton redirectTo="/basvuru" />
          </>
        )}
      </NightBar>
      <main id="icerik" tabIndex={-1} className="mx-auto max-w-4xl px-5 py-10 outline-none sm:px-8">
        {children}
      </main>
    </>
  );
}
