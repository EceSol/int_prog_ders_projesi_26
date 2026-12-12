import type { ReactNode } from 'react';
import { SubNav } from '@/components/sub-nav';

export default async function SelectionLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ eventId: string }>;
}) {
  // Menü bağlantıları küçük harfle karşılaştırılır; adresteki kimlik büyük yazılmış olabilir.
  const base = `/panel/${(await params).eventId.toLowerCase()}/secim`;
  return (
    <>
      <h1 className="text-3xl font-bold tracking-tight">Seçim</h1>
      <p className="mt-2 max-w-prose text-ink-soft">
        Adayları ölçütlere göre puanla, asil ve yedek listesini çıkar.
      </p>
      <SubNav
        label="Seçim bölümleri"
        items={[
          { href: base, label: 'Genel bakış' },
          { href: `${base}/kriterler`, label: 'Kriterler' },
          { href: `${base}/puanlama`, label: 'Puanlama' },
          { href: `${base}/liste`, label: 'Liste' },
        ]}
      />
      <div className="mt-8">{children}</div>
    </>
  );
}
