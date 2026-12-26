import Link from 'next/link';
import { getMyCertificates } from '@/lib/server-api';
import { formatDateTime } from '@/lib/selection';
import { EmptyState, textLink, buttonClass } from '@/components/ui';
export const metadata = { title: 'Belgelerim' };
export default async function Page() {
  const docs = await getMyCertificates();
  return (
    <div className="grid gap-6">
      <Link className={textLink} href="/panel">
        ← Etkinliklerim
      </Link>
      <h1 className="text-3xl font-bold">Belgelerim</h1>
      {!docs.length && (
        <EmptyState title="Henüz belgen yok">Etkinliklerden aldığın belgeler burada görünür.</EmptyState>
      )}
      {docs.map((doc) => (
        <article
          key={doc.id}
          className="pixel-frame grid gap-3 bg-surface p-5 wrap-anywhere [--frame:var(--line)]"
        >
          <p className="text-ink-soft">
            {doc.eventName} · {formatDateTime(doc.issuedAt)}
          </p>
          <h2 className="text-xl font-bold">{doc.title}</h2>
          {doc.category && (
            <p>
              {doc.category} · {doc.rank}. sıra
            </p>
          )}
          <div className="flex flex-wrap items-center gap-5">
            {doc.status === 'valid' ? (
              <a className={buttonClass('primary')} href={`/api/certificates/${doc.id}/pdf`} download>
                PDF indir
              </a>
            ) : (
              <strong className="text-danger">İptal edildi · {formatDateTime(doc.revokedAt)}</strong>
            )}
            <Link className={textLink} href={'/belge/' + doc.serialNo}>
              Belgeyi doğrula
            </Link>
          </div>
        </article>
      ))}
    </div>
  );
}
