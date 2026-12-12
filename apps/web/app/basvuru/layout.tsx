import Link from 'next/link';
import type { ReactNode } from 'react';
import { SignOutButton } from '@/app/panel/sign-out-button';
import { getMe } from '@/lib/server-api';
import { SITE_NAME } from '@/lib/site';

/** Başvuru sayfalarının çerçevesi. Oturum açmak gerekmez: oturumsuz ziyaretçi bağlantı isteme formunu görür. */
export default async function ApplyLayout({ children }: { children: ReactNode }) {
  const me = await getMe();
  return (
    <>
      <a
        href="#icerik"
        className="sr-only rounded-control bg-action font-semibold text-on-action focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-10 focus:px-4 focus:py-2"
      >
        İçeriğe geç
      </a>
      <header className="bg-loom text-white">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center gap-x-6 gap-y-1 px-5 py-3 sm:px-8">
          <Link href="/" className="mr-auto font-bold outline-offset-4 focus-visible:outline-knot-yellow">
            {SITE_NAME}
          </Link>
          {me && (
            <>
              <Link
                href="/basvuru"
                className="font-semibold outline-offset-4 focus-visible:outline-knot-yellow"
              >
                Başvurularım
              </Link>
              <span className="max-w-56 truncate text-knot-mist">{me.email}</span>
              <SignOutButton redirectTo="/basvuru" />
            </>
          )}
        </div>
      </header>
      <main id="icerik" className="mx-auto max-w-4xl px-5 py-10 sm:px-8">
        {children}
      </main>
    </>
  );
}
