import Link from 'next/link';
import type { ReactNode } from 'react';
import { Carpet, CarpetBand } from '@/components/carpet';
import { SITE_NAME } from '@/lib/site';

export default function AccountLayout({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[minmax(0,42fr)_minmax(0,58fr)]">
      <div className="warp sticky top-0 hidden h-dvh lg:block">
        <Carpet className="mx-auto h-full w-full" />
      </div>
      <CarpetBand id="hesap-bordur" className="lg:hidden" />
      <div className="flex flex-col px-5 py-8 sm:px-10 lg:min-h-dvh lg:px-16 lg:py-12 xl:px-24">
        <Link href="/" className="self-start font-semibold text-ink-soft hover:text-action-strong">
          {SITE_NAME}
        </Link>
        <main className="mt-10 w-full max-w-md lg:my-auto lg:py-12">{children}</main>
      </div>
    </div>
  );
}
