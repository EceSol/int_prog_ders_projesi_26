import { CATEGORY_LABELS } from '@gamejam/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { EmptyState, Notice, textLink } from '@/components/ui';
import { getSelectionOverview, isEventArchived } from '@/lib/server-api';
import { AutoAssign } from './auto-assign';
import { ManualAssign } from './manual-assign';
import { ArchivedNote, DataTable, Stat, td, th } from './_parts';

export const metadata: Metadata = { title: 'Seçim · Genel bakış' };

export default async function SelectionOverviewPage({ params }: { params: Promise<{ eventId: string }> }) {
  const { eventId } = await params;
  const [overview, archived] = await Promise.all([getSelectionOverview(eventId), isEventArchived(eventId)]);
  const base = `/panel/${eventId.toLowerCase()}/secim`;
  const { counts } = overview;
  const canAssign = overview.stageEnded === true && overview.criteriaSet !== null;
  const hiddenAwaiting = counts.awaitingAssignment - overview.awaiting.length;
  const hiddenScoring = counts.evaluating - overview.scoring.length;

  return (
    <div className="grid gap-10">
      {!overview.criteriaSet && (
        <Notice tone="danger">
          Etkin bir ölçüt kümesi yok; atama ve puanlama başlayamaz.{' '}
          <Link href={`${base}/kriterler`} className={textLink}>
            Kriterleri hazırla
          </Link>
        </Notice>
      )}
      {overview.stageEnded !== true && (
        <p className="max-w-prose rounded-control bg-surface px-4 py-3">
          {overview.stageEnded === null
            ? 'Takvimde başvuru dönemi tanımlı değil; atama yapılamaz.'
            : 'Başvuru dönemi henüz bitmedi. Atama, dönem bittikten sonra yapılır.'}
        </p>
      )}

      <section aria-labelledby="durum">
        <h2 id="durum" className="text-xl font-bold">
          Durum
        </h2>
        <dl className="mt-4 grid grid-cols-2 gap-4 lg:grid-cols-4">
          <Stat label="Değerlendirilecek başvuru" value={counts.candidates} />
          <Stat label="Atama bekleyen" value={counts.awaitingAssignment} />
          <Stat label="Puanlanıyor" value={counts.evaluating} />
          <Stat label="Puanlaması tamam" value={counts.complete} />
        </dl>
        <p className="mt-3 text-ink-soft">
          Her başvuru {overview.evaluatorsPerApplication} organizatör tarafından, birbirinden bağımsız
          puanlanır.
          {overview.criteriaSet && ` Geçerli ölçüt sürümü: ${overview.criteriaSet.version}.`}
        </p>
        <div className="mt-4">
          {archived ? (
            <ArchivedNote />
          ) : (
            <AutoAssign
              eventId={eventId}
              disabled={!canAssign}
              required={overview.evaluatorsPerApplication}
            />
          )}
        </div>
      </section>

      <section aria-labelledby="organizatorler">
        <h2 id="organizatorler" className="text-xl font-bold">
          Organizatörlerin işi
        </h2>
        {overview.evaluators.length === 0 ? (
          <div className="mt-4">
            <EmptyState title="Etkin organizatör yok">
              Puanlama için en az bir etkin organizatör gerekir.
            </EmptyState>
          </div>
        ) : (
          <div className="mt-4">
            <DataTable label="Organizatörlerin puanlama durumu" minWidth="min-w-[30rem]">
              <thead>
                <tr>
                  <th scope="col" className={th}>
                    Organizatör
                  </th>
                  <th scope="col" className={th}>
                    Eksik (puan bekleyen)
                  </th>
                  <th scope="col" className={th}>
                    Gönderilen
                  </th>
                  <th scope="col" className={th}>
                    Çekilen
                  </th>
                </tr>
              </thead>
              <tbody>
                {overview.evaluators.map((person) => (
                  <tr key={person.id}>
                    <th scope="row" className={`${td} font-semibold`}>
                      {person.name}
                    </th>
                    <td className={td}>{person.pending}</td>
                    <td className={td}>{person.submitted}</td>
                    <td className={td}>{person.recused}</td>
                  </tr>
                ))}
              </tbody>
            </DataTable>
          </div>
        )}
      </section>

      <section aria-labelledby="atama-bekleyen">
        <h2 id="atama-bekleyen" className="text-xl font-bold">
          Atama bekleyen başvurular
        </h2>
        {overview.awaiting.length === 0 ? (
          <div className="mt-4">
            <EmptyState title="Atama bekleyen başvuru yok">
              Doğrulanmış her başvuruya gereken sayıda değerlendirici atanmış.
            </EmptyState>
          </div>
        ) : (
          <>
            <p className="mt-2 text-ink-soft">
              {archived ? '' : 'Otomatik atamayı beklemeden elle de atayabilirsin.'}
              {hiddenAwaiting > 0 && ` İlk ${overview.awaiting.length} başvuru gösteriliyor.`}
            </p>
            <div className="mt-4">
              <DataTable label="Atama bekleyen başvurular" minWidth="min-w-[40rem]">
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
                      Atanan
                    </th>
                    {!archived && (
                      <th scope="col" className={th}>
                        Elle ata
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {overview.awaiting.map((row) => (
                    <tr key={row.applicationId}>
                      <td className={td}>{row.number}</td>
                      <th scope="row" className={`${td} font-semibold`}>
                        {row.fullName}
                      </th>
                      <td className={td}>{CATEGORY_LABELS[row.category]}</td>
                      <td className={td}>
                        {row.assigned} / {overview.evaluatorsPerApplication}
                      </td>
                      {!archived && (
                        <td className={`${td} min-w-64`}>
                          <ManualAssign
                            eventId={eventId}
                            applicationId={row.applicationId}
                            applicationNumber={row.number}
                            evaluators={overview.evaluators}
                          />
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </DataTable>
            </div>
          </>
        )}
      </section>

      <section aria-labelledby="puan-bekleyen">
        <h2 id="puan-bekleyen" className="text-xl font-bold">
          Puan bekleyen başvurular
        </h2>
        {overview.scoring.length === 0 ? (
          <div className="mt-4">
            <EmptyState title="Puan bekleyen başvuru yok">
              Değerlendirici atanmış her başvurunun puanları tamamlanmış.
            </EmptyState>
          </div>
        ) : (
          <>
            <p className="mt-2 max-w-prose text-ink-soft">
              Değerlendiricisi atanmış ama puanları henüz tamamlanmamış başvurular. Liste, bunlar
              tamamlanmadan eksiksiz çıkmaz.
              {hiddenScoring > 0 && ` İlk ${overview.scoring.length} başvuru gösteriliyor.`}
            </p>
            <div className="mt-4">
              <DataTable label="Puan bekleyen başvurular" minWidth="min-w-[40rem]">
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
                      Gönderilen puan
                    </th>
                    <th scope="col" className={th}>
                      Puan bekleyen organizatör
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {overview.scoring.map((row) => (
                    <tr key={row.applicationId}>
                      <td className={td}>{row.number}</td>
                      <th scope="row" className={`${td} font-semibold`}>
                        {row.fullName}
                      </th>
                      <td className={td}>{CATEGORY_LABELS[row.category]}</td>
                      <td className={td}>
                        {row.submitted} / {overview.evaluatorsPerApplication}
                      </td>
                      <td className={td}>{row.waitingOn.length > 0 ? row.waitingOn.join(', ') : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </DataTable>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
