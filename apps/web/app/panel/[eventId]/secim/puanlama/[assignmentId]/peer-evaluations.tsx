import { Badge, DataTable, td, th } from '../../_parts';
import { formatDateTime, type ApplicationEvaluations } from '@/lib/selection';

/**
 * Kendi puanını gönderen değerlendiricinin gördüğü öteki değerlendirmeler. Bağımsızlık kuralı API'de uygulanır:
 * puanını göndermeyen kişiye bu uç zaten açılmaz, bekleyen taslaklar hiçbir zaman görünmez.
 */
export function PeerEvaluations({ data }: { data: ApplicationEvaluations | null }) {
  return (
    <section aria-labelledby="oteki" className="grid gap-4">
      <div>
        <h3 id="oteki" className="text-lg font-bold">
          Öteki değerlendirmeler
        </h3>
        <p className="mt-1 max-w-prose text-ink-soft">
          Kendi puanını gönderdiğin için bu başvurunun gönderilmiş öteki puanlarını görebilirsin.
        </p>
      </div>
      {data === null ? (
        <p className="rounded-control bg-surface px-4 py-3">
          Öteki değerlendirmeler şu an alınamadı. Sayfayı biraz sonra yenile.
        </p>
      ) : (
        data.criteriaSets.map((set) => {
          const others = set.evaluations.filter((evaluation) => !evaluation.mine);
          return (
            <div key={set.id} className="grid gap-3">
              <h4 className="font-semibold">Ölçüt sürümü {set.version}</h4>
              {others.length === 0 ? (
                <p className="rounded-control bg-surface px-4 py-3">
                  Bu sürümde henüz başka bir değerlendirici puanını göndermedi.
                </p>
              ) : (
                <>
                  <DataTable
                    label={`Sürüm ${set.version} değerlendirmeleri`}
                    minWidth={set.evaluations.length > 2 ? 'min-w-[36rem]' : 'min-w-[28rem]'}
                  >
                    <thead>
                      <tr>
                        <th scope="col" className={th}>
                          Ölçüt
                        </th>
                        {set.evaluations.map((evaluation) => (
                          <th key={evaluation.assignmentId} scope="col" className={th}>
                            {evaluation.mine ? 'Sen' : evaluation.evaluatorName}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {set.criteria.map((criterion) => (
                        <tr key={criterion.id}>
                          <th scope="row" className={`${td} font-semibold`}>
                            {criterion.name}
                            <span className="block font-normal text-ink-soft">
                              {criterion.minScore}–{criterion.maxScore}
                            </span>
                          </th>
                          {set.evaluations.map((evaluation) => (
                            <td key={evaluation.assignmentId} className={td}>
                              {evaluation.scores[criterion.id] === undefined ? (
                                <Badge>Girilmedi</Badge>
                              ) : (
                                evaluation.scores[criterion.id]
                              )}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </DataTable>
                  <ul className="grid gap-3">
                    {others
                      .filter((evaluation) => evaluation.privateNote)
                      .map((evaluation) => (
                        <li key={evaluation.assignmentId}>
                          <p className="text-[0.9375rem] text-ink-soft">
                            {evaluation.evaluatorName} · {formatDateTime(evaluation.submittedAt)}
                          </p>
                          <p className="max-w-prose whitespace-pre-line">{evaluation.privateNote}</p>
                        </li>
                      ))}
                  </ul>
                </>
              )}
            </div>
          );
        })
      )}
    </section>
  );
}
