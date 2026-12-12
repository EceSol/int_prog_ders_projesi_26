import { ASSIGNMENT_STATUS_LABELS, CATEGORY_LABELS } from '@gamejam/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { EmptyState, Notice, textLink } from '@/components/ui';
import { APPLICATION_STATUS_LABELS } from '@/lib/labels';
import { listMyAssignments } from '@/lib/server-api';
import type { MyAssignments } from '@/lib/selection';
import { Badge, DataTable, td, th } from '../_parts';

export const metadata: Metadata = { title: 'Seçim · Puanlama' };

function AssignmentTable({
  label,
  base,
  items,
}: {
  label: string;
  base: string;
  items: MyAssignments['items'];
}) {
  return (
    <DataTable label={label} minWidth="min-w-[36rem]">
      <thead>
        <tr>
          <th scope="col" className={th}>
            No
          </th>
          <th scope="col" className={th}>
            Aday
          </th>
          <th scope="col" className={th}>
            Kategori
          </th>
          <th scope="col" className={th}>
            Sınıf
          </th>
          <th scope="col" className={th}>
            Durum
          </th>
        </tr>
      </thead>
      <tbody>
        {items.map((item) => (
          <tr key={item.id}>
            <td className={td}>{item.applicationNumber}</td>
            <th scope="row" className={`${td} font-semibold`}>
              <Link href={`${base}/${item.id}`} className={textLink}>
                {item.applicantName}
              </Link>
            </th>
            <td className={td}>{CATEGORY_LABELS[item.category]}</td>
            <td className={td}>{item.classYear}</td>
            <td className={td}>
              <span className="flex flex-wrap gap-2">
                <Badge tone={item.status === 'submitted' ? 'success' : 'plain'}>
                  {ASSIGNMENT_STATUS_LABELS[item.status]}
                </Badge>
                {item.rescore && item.status === 'pending' && item.applicationStatus === 'in_review' && (
                  <Badge tone="danger">Yeniden puanlanacak</Badge>
                )}
                {item.status === 'pending' && item.applicationStatus !== 'in_review' && (
                  <Badge>Başvuru: {APPLICATION_STATUS_LABELS[item.applicationStatus]}</Badge>
                )}
              </span>
            </td>
          </tr>
        ))}
      </tbody>
    </DataTable>
  );
}

export default async function ScoringPage({
  params,
  searchParams,
}: {
  params: Promise<{ eventId: string }>;
  searchParams: Promise<{ yerine?: string }>;
}) {
  const { eventId } = await params;
  const { yerine } = await searchParams;
  const { criteriaSet, items } = await listMyAssignments(eventId);
  const base = `/panel/${eventId.toLowerCase()}/secim/puanlama`;
  // Başvuru değerlendirmeden çıktıysa (örn. geri çekildiyse) puan beklenmez; bekleyenlerden ayrı gösterilir.
  const pending = items.filter((item) => item.status === 'pending' && item.applicationStatus === 'in_review');
  const closed = items.filter((item) => item.status === 'pending' && item.applicationStatus !== 'in_review');
  const submitted = items.filter((item) => item.status === 'submitted');
  const recused = items.filter((item) => item.status === 'recused');

  // Çekilme sonrası yönlendirmeyle gelinir. "yok": yer gerçekten boş kaldı (elle atama önerilir).
  // "yapilmadi": yerine atama yapılmadı ama bekleyen bir iş de yok (başvuru artık değerlendirilmiyor ya da
  // atamalar henüz açılmadı); bu durumda personel önerisi yapılmaz.
  const unfilled =
    yerine === 'yok' ? (
      <Notice tone="danger">
        Atamadan çekildin, ama yerine başka bir organizatör atanamadı: bu başvuru şu an eksik
        değerlendiriciyle bekliyor. Genel bakıştan elle atama yapılabilir ya da diğer organizatörlere haber
        verebilirsin.{' '}
        <Link href={`/panel/${eventId.toLowerCase()}/secim`} className={textLink}>
          Genel bakışa git
        </Link>
      </Notice>
    ) : yerine === 'yapilmadi' ? (
      <Notice tone="success">
        Atamadan çekildin. Yerine yeni bir atama yapılmadı: başvuru artık değerlendirilmiyor ya da atamalar
        henüz açılmadı.
      </Notice>
    ) : null;

  if (!criteriaSet) {
    return (
      <div className="grid gap-6">
        {unfilled}
        <EmptyState title="Puanlama henüz başlamadı">
          Etkin bir ölçüt kümesi olmadığı için sana atama yapılmadı. Kriterler bölümünden bir küme
          etkinleştirilmesi gerekir.
        </EmptyState>
      </div>
    );
  }
  if (items.length === 0) {
    return (
      <div className="grid gap-6">
        {unfilled}
        <EmptyState title="Sana atanmış başvuru yok">
          Başvuru dönemi bitince değerlendirici ataması yapılır. Atama olunca başvurular burada görünür.
        </EmptyState>
      </div>
    );
  }

  return (
    <div className="grid gap-10">
      {unfilled}
      <p className="max-w-prose text-ink-soft">
        Yalnızca sana atanan başvuruları görürsün. Başkalarının puanlarını, kendi puanını gönderdikten sonra
        görebilirsin. Ölçüt sürümü: {criteriaSet.version}.
      </p>
      <section aria-labelledby="bekleyen">
        <h2 id="bekleyen" className="text-xl font-bold">
          Bekleyenler ({pending.length})
        </h2>
        <div className="mt-4">
          {pending.length > 0 ? (
            <AssignmentTable label="Puanlanmayı bekleyen başvurular" base={base} items={pending} />
          ) : (
            <EmptyState title="Bekleyen başvuru yok">Sana atanan bütün başvuruları puanladın.</EmptyState>
          )}
        </div>
      </section>
      {closed.length > 0 && (
        <section aria-labelledby="kapanan">
          <h2 id="kapanan" className="text-xl font-bold">
            Puan beklenmeyenler ({closed.length})
          </h2>
          <p className="mt-2 max-w-prose text-ink-soft">
            Bu başvurular değerlendirmeden çıktı (örneğin aday başvurusunu geri çekti); senden puan
            beklenmiyor.
          </p>
          <div className="mt-4">
            <AssignmentTable label="Puan beklenmeyen başvurular" base={base} items={closed} />
          </div>
        </section>
      )}
      {submitted.length > 0 && (
        <section aria-labelledby="gonderilen">
          <h2 id="gonderilen" className="text-xl font-bold">
            Gönderdiklerim ({submitted.length})
          </h2>
          <div className="mt-4">
            <AssignmentTable label="Puanı gönderilmiş başvurular" base={base} items={submitted} />
          </div>
        </section>
      )}
      {recused.length > 0 && (
        <section aria-labelledby="cekilen">
          <h2 id="cekilen" className="text-xl font-bold">
            Çekildiklerim ({recused.length})
          </h2>
          <div className="mt-4">
            <AssignmentTable label="Çekildiğim başvurular" base={base} items={recused} />
          </div>
        </section>
      )}
    </div>
  );
}
