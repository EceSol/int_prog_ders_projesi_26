import { ASSIGNMENT_STATUS_LABELS, CATEGORY_LABELS } from '@gamejam/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { EmptyState, textLink } from '@/components/ui';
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
                {item.rescore && item.status === 'pending' && (
                  <Badge tone="danger">Yeniden puanlanacak</Badge>
                )}
              </span>
            </td>
          </tr>
        ))}
      </tbody>
    </DataTable>
  );
}

export default async function ScoringPage({ params }: { params: Promise<{ eventId: string }> }) {
  const { eventId } = await params;
  const { criteriaSet, items } = await listMyAssignments(eventId);
  const base = `/panel/${eventId.toLowerCase()}/secim/puanlama`;
  const pending = items.filter((item) => item.status === 'pending');
  const submitted = items.filter((item) => item.status === 'submitted');
  const recused = items.filter((item) => item.status === 'recused');

  if (!criteriaSet) {
    return (
      <EmptyState title="Puanlama henüz başlamadı">
        Etkin bir ölçüt kümesi olmadığı için sana atama yapılmadı. Kriterler bölümünden bir küme
        etkinleştirilmesi gerekir.
      </EmptyState>
    );
  }
  if (items.length === 0) {
    return (
      <EmptyState title="Sana atanmış başvuru yok">
        Başvuru dönemi bitince değerlendirici ataması yapılır. Atama olunca başvurular burada görünür.
      </EmptyState>
    );
  }

  return (
    <div className="grid gap-10">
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
