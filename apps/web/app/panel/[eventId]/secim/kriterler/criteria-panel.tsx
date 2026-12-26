import { EmptyState } from '@/components/ui';
import { isEventArchived, listCriteriaSets } from '@/lib/server-api';
import { type CriterionView, formatDateTime } from '@/lib/selection';
import { ArchivedNote, Badge, DataTable, td, th } from '../_parts';
import { CriteriaEditor } from './criteria-editor';
import { NewVersionButton } from './new-version-button';

const STATUS_LABELS = { draft: 'Taslak', active: 'Etkin', retired: 'Kullanımdan kalktı' } as const;

function CriteriaTable({ label, criteria }: { label: string; criteria: readonly CriterionView[] }) {
  return (
    <DataTable label={label}>
      <thead>
        <tr>
          <th scope="col" className={th}>
            Ölçüt
          </th>
          <th scope="col" className={th}>
            Puan aralığı
          </th>
          <th scope="col" className={th}>
            Ağırlık
          </th>
        </tr>
      </thead>
      <tbody>
        {criteria.map((criterion) => (
          <tr key={criterion.id}>
            <th scope="row" className={`${td} font-semibold`}>
              {criterion.name}
              {criterion.description && (
                <span className="block font-normal text-ink-soft">{criterion.description}</span>
              )}
            </th>
            <td className={td}>
              {criterion.minScore} – {criterion.maxScore}
            </td>
            <td className={td}>%{criterion.weight}</td>
          </tr>
        ))}
      </tbody>
    </DataTable>
  );
}

export async function CriteriaPanel({
  eventId,
  jury = false,
  locked = false,
}: {
  eventId: string;
  jury?: boolean;
  locked?: boolean;
}) {
  const [sets, archived] = await Promise.all([listCriteriaSets(eventId, jury), isEventArchived(eventId)]);
  const endpoint = `/events/${encodeURIComponent(eventId)}${jury ? '/jury' : ''}/criteria-sets`;
  const active = sets.find((set) => set.status === 'active');
  const draft = sets.find((set) => set.status === 'draft');

  return (
    <div className="grid gap-10">
      <p className="max-w-prose text-ink-soft">
        {jury ? 'Oyunlar' : 'Adaylar'} bu ölçütlere göre 0–100 üzerinden puanlanır. Ağırlıkların toplamı tam
        100 olmalı. İlk puan gönderilince küme kilitlenir; değiştirmek için yeni bir sürüm açılır.
      </p>

      <section aria-labelledby="etkin">
        <h2 id="etkin" className="text-xl font-bold">
          Etkin ölçütler
        </h2>
        {active ? (
          <div className="mt-4 grid gap-3">
            <p className="text-ink-soft">
              Sürüm {active.version}
              {active.lockedAt
                ? ` · ${formatDateTime(active.lockedAt)} tarihinde puanlama başladığı için kilitli`
                : ' · henüz puan gönderilmedi, kilitli değil'}
            </p>
            <CriteriaTable label={`Sürüm ${active.version} ölçütleri`} criteria={active.criteria} />
          </div>
        ) : (
          <div className="mt-4">
            <EmptyState title="Henüz etkin ölçüt kümesi yok">
              Aşağıdan bir taslak hazırla, ağırlıkları 100’e tamamla ve etkinleştir. Etkinleşmeden atama ve
              puanlama başlamaz.
            </EmptyState>
          </div>
        )}
      </section>

      <section aria-labelledby="taslak">
        <h2 id="taslak" className="text-xl font-bold">
          {draft ? `Taslak (sürüm ${draft.version})` : 'Yeni sürüm'}
        </h2>
        <div className="mt-4">
          {locked ? (
            <p>Sonuçlar açıklandı. Ölçütler kilitli.</p>
          ) : archived ? (
            <div className="grid gap-3">
              <ArchivedNote />
              {draft && (
                <CriteriaTable label={`Taslak sürüm ${draft.version} ölçütleri`} criteria={draft.criteria} />
              )}
            </div>
          ) : draft ? (
            <CriteriaEditor
              key={draft.id}
              endpoint={endpoint}
              jury={jury}
              setId={draft.id}
              version={draft.version}
              initial={draft.criteria}
              initialRevision={draft.revision}
            />
          ) : (
            <div className="grid gap-3">
              <p className="max-w-prose text-ink-soft">
                {active
                  ? 'Yeni sürüm, etkin kümenin bir kopyası olarak açılır; istediğin gibi değiştirip etkinleştirirsin.'
                  : 'İlk ölçüt kümesini oluştur.'}
              </p>
              <NewVersionButton
                endpoint={endpoint}
                copyFromActive={Boolean(active)}
                label={active ? 'Yeni sürüm taslağı aç' : 'Taslak oluştur'}
              />
            </div>
          )}
        </div>
      </section>

      {sets.length > 0 && (
        <section aria-labelledby="gecmis">
          <h2 id="gecmis" className="text-xl font-bold">
            Sürüm geçmişi
          </h2>
          <div className="mt-4">
            <DataTable label="Ölçüt kümesi sürümleri" minWidth="min-w-[34rem]">
              <thead>
                <tr>
                  <th scope="col" className={th}>
                    Sürüm
                  </th>
                  <th scope="col" className={th}>
                    Durum
                  </th>
                  <th scope="col" className={th}>
                    Oluşturulma
                  </th>
                  <th scope="col" className={th}>
                    Kilitlenme
                  </th>
                  <th scope="col" className={th}>
                    Ağırlık toplamı
                  </th>
                </tr>
              </thead>
              <tbody>
                {sets.map((set) => (
                  <tr key={set.id}>
                    <th scope="row" className={`${td} font-semibold`}>
                      {set.version}
                    </th>
                    <td className={td}>
                      <Badge tone={set.status === 'active' ? 'success' : 'plain'}>
                        {STATUS_LABELS[set.status]}
                      </Badge>
                    </td>
                    <td className={td}>{formatDateTime(set.createdAt)}</td>
                    <td className={td}>{formatDateTime(set.lockedAt)}</td>
                    <td className={td}>{set.weightTotal}</td>
                  </tr>
                ))}
              </tbody>
            </DataTable>
          </div>
        </section>
      )}
    </div>
  );
}
