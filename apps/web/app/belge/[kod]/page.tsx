import Link from 'next/link';
import { CERTIFICATE_LABELS, serialSchema } from '@gamejam/shared';
import { verifyCertificate } from '@/lib/server-api';
import { formatDateTime } from '@/lib/selection';
import { textLink } from '@/components/ui';
import { SkyBand } from '@/components/brand';
export const metadata = { title: 'Belge doğrulama', robots: { index: false, follow: false } };
export default async function Page({ params }: { params: Promise<{ kod: string }> }) {
  const { kod } = await params;
  const item = serialSchema.safeParse(kod).success ? await verifyCertificate(kod) : null;
  return (
    <>
      <SkyBand />
      <main className="mx-auto grid max-w-2xl gap-6 px-6 py-14">
        <h1 className="font-pixel text-3xl">Belge doğrulama</h1>
        <section className="pixel-frame grid gap-4 bg-surface p-6 wrap-anywhere [--frame:var(--line)]">
          <h2 className={`text-2xl font-bold ${item?.status === 'valid' ? 'text-done' : 'text-danger'}`}>
            {!item ? 'Belge bulunamadı' : item.status === 'valid' ? 'Belge geçerli' : 'Belge geçersiz'}
          </h2>
          {item ? (
            <>
              {item.revokedAt && <p>{formatDateTime(item.revokedAt)} tarihinde iptal edildi.</p>}
              <p>
                {item.eventName} · {CERTIFICATE_LABELS[item.kind]} belgesi
              </p>
              <p>Belge sahibi · {item.initials}</p>
              <p>Veriliş tarihi · {formatDateTime(item.issuedAt)}</p>
              <p className="text-ink-soft">Belge numarası · {kod}</p>
            </>
          ) : (
            <p>Belgedeki numarayı kontrol et.</p>
          )}
        </section>
        <Link className={textLink} href="/">
          Ana sayfa
        </Link>
      </main>
    </>
  );
}
