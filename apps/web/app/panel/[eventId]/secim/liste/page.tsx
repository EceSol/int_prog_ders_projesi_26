import { CATEGORY_LABELS, OUTCOME_LABELS } from '@gamejam/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { buttonClass, EmptyState, Notice, textLink } from '@/components/ui';
import { APPLICATION_STATUS_LABELS } from '@/lib/labels';
import { entryFlags, formatDateTime, formatScore, type ListDetail, type ListEntry } from '@/lib/selection';
import { getSelectionList, listSelectionLists } from '@/lib/server-api';
import { Badge, DataTable, td, th } from '../_parts';
import { CreateListForm } from './create-list-form';
import { FinalizeButton } from './finalize-button';
import { MoveEntry } from './move-entry';

export const metadata: Metadata = { title: 'Seçim · Liste' };

const STATUS_LABELS = { draft: 'Taslak', final: 'Kesin', superseded: 'Yerine yenisi geçti' } as const;
const OUTCOME_TONE = { selected: 'success', waitlisted: 'plain', rejected: 'danger' } as const;

function Breakdown({ list, entry }: { list: ListDetail; entry: ListEntry }) {
  const extra = (entry.breakdown.priorityClassPoints ?? 0) + (entry.breakdown.previousRejectionPoints ?? 0);
  return (
    <ul className="grid gap-0.5 text-[0.9375rem]">
      {list.criteria.map((criterion) => (
        <li key={criterion.id}>
          <span className="text-ink-soft">{criterion.name}:</span>{' '}
          {formatScore(entry.breakdown[`criterion:${criterion.id}`] ?? 0)}
        </li>
      ))}
      <li>
        <span className="text-ink-soft">Temel puan:</span> {formatScore(entry.breakdown.base ?? 0)}
      </li>
      {extra > 0 && (
        <li>
          <span className="text-ink-soft">Ek puan:</span> +{formatScore(extra)}
        </li>
      )}
      <li>
        <span className="text-ink-soft">Değerlendirici:</span> {entry.breakdown.evaluatorCount ?? 0}
        {(entry.breakdown.gap ?? 0) > 0 && ` · fark ${formatScore(entry.breakdown.gap ?? 0)}`}
      </li>
    </ul>
  );
}

function CategoryTable({
  eventId,
  list,
  category,
  entries,
}: {
  eventId: string;
  list: ListDetail;
  category: 'programmer' | 'designer';
  entries: ListEntry[];
}) {
  const quota = list.quotas.find((item) => item.category === category);
  const count = (outcome: ListEntry['outcome']) =>
    entries.filter((entry) => entry.outcome === outcome).length;
  const editable = list.status === 'draft';

  return (
    <section aria-labelledby={`kategori-${category}`}>
      <h3 id={`kategori-${category}`} className="text-lg font-bold">
        {CATEGORY_LABELS[category]}
      </h3>
      <p className="mt-1 text-ink-soft">
        Asil {count('selected')} / {quota?.capacity ?? 0} · Yedek {count('waitlisted')} /{' '}
        {quota?.waitlistCapacity ?? 0} · Ret {count('rejected')}
      </p>
      <div className="mt-4">
        {entries.length === 0 ? (
          <EmptyState title="Bu kategoride aday yok" />
        ) : (
          <DataTable label={`${CATEGORY_LABELS[category]} sıralaması`} minWidth="min-w-[56rem]">
            <thead>
              <tr>
                <th scope="col" className={th}>
                  Sıra
                </th>
                <th scope="col" className={th}>
                  Aday
                </th>
                <th scope="col" className={th}>
                  Puan
                </th>
                <th scope="col" className={th}>
                  Dağılım (0–100)
                </th>
                <th scope="col" className={th}>
                  İşaretler
                </th>
                <th scope="col" className={th}>
                  Sonuç
                </th>
                {editable && (
                  <th scope="col" className={th}>
                    Elle değiştir
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {entries.map((entry) => {
                const flags = entryFlags(entry);
                return (
                  <tr key={entry.id}>
                    <td className={td}>{entry.rank}</td>
                    <th scope="row" className={`${td} font-semibold`}>
                      {entry.fullName}
                      <span className="block font-normal text-ink-soft">
                        Başvuru {entry.applicationNumber} · {entry.classYear}. sınıf ·{' '}
                        {APPLICATION_STATUS_LABELS[entry.applicationStatus]}
                      </span>
                    </th>
                    <td className={`${td} font-semibold`}>{formatScore(entry.score)}</td>
                    <td className={td}>
                      <Breakdown list={list} entry={entry} />
                    </td>
                    <td className={td}>
                      {flags.length === 0 ? (
                        '—'
                      ) : (
                        <span className="flex flex-wrap gap-1.5">
                          {flags.map((flag) => (
                            <Badge key={flag} tone={flag === 'Tartışmalı' ? 'danger' : 'plain'}>
                              {flag}
                            </Badge>
                          ))}
                        </span>
                      )}
                      {entry.manualReason && (
                        <span className="mt-2 block text-[0.9375rem] text-ink-soft">
                          Gerekçe: {entry.manualReason}
                        </span>
                      )}
                    </td>
                    <td className={td}>
                      <Badge tone={OUTCOME_TONE[entry.outcome]}>{OUTCOME_LABELS[entry.outcome]}</Badge>
                    </td>
                    {editable && (
                      <td className={td}>
                        <MoveEntry
                          eventId={eventId}
                          listId={list.id}
                          entryId={entry.id}
                          current={entry.outcome}
                          name={entry.fullName}
                        />
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </DataTable>
        )}
      </div>
    </section>
  );
}

export default async function SelectionListPage({
  params,
  searchParams,
}: {
  params: Promise<{ eventId: string }>;
  searchParams: Promise<{ liste?: string }>;
}) {
  const { eventId } = await params;
  const { liste } = await searchParams;
  const lists = await listSelectionLists(eventId);
  const base = `/panel/${eventId.toLowerCase()}/secim/liste`;
  const hasFinal = lists.some((item) => item.status === 'final');

  if (lists.length === 0) {
    return (
      <div className="grid gap-6">
        <EmptyState title="Henüz liste yok">
          Değerlendirmeler tamamlanınca burada asil ve yedek listesi hazırlanır. Puanlar gönderilmiş
          başvurular listeye girer; eksik olanlar ayrıca bildirilir.
        </EmptyState>
        <CreateListForm eventId={eventId} hasFinal={false} />
      </div>
    );
  }

  const list = await getSelectionList(eventId, liste ?? lists[0]!.id);
  const exportHref = `/api/events/${eventId}/selection-lists/${list.id}/export`;
  const programmers = list.entries.filter((entry) => entry.category === 'programmer');
  const designers = list.entries.filter((entry) => entry.category === 'designer');

  return (
    <div className="grid gap-10">
      <section aria-labelledby="liste-baslik" className="grid gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <h2 id="liste-baslik" className="text-2xl font-bold tracking-tight">
            Sürüm {list.version}
          </h2>
          <Badge tone={list.status === 'final' ? 'success' : 'plain'}>{STATUS_LABELS[list.status]}</Badge>
          {list.correction && <Badge>Düzeltme taslağı</Badge>}
        </div>
        <p className="text-ink-soft">
          {list.createdByName ? `${list.createdByName} hazırladı · ` : ''}
          {formatDateTime(list.createdAt)}
          {list.finalizedAt && ` · ${formatDateTime(list.finalizedAt)} tarihinde kesinleşti`} · Ölçüt sürümü{' '}
          {list.criteriaSet.version} · Eşik {list.settings.scoreThreshold} puan
        </p>
        {list.reason && <p>Gerekçe: {list.reason}</p>}
        {list.status === 'superseded' && (
          <Notice tone="danger">
            Bu liste artık geçerli değil; yerine yeni bir sürüm kesinleşti. Kayıt olarak saklanır.
          </Notice>
        )}
        {list.missing.length > 0 && (
          <Notice tone="danger">
            {list.missing.length} başvurunun değerlendirmesi eksik; bu başvurular listede yok:{' '}
            {list.missing
              .slice(0, 10)
              .map((row) => `${row.number} (${row.submitted}/${row.required})`)
              .join(', ')}
            {list.missing.length > 10 && ' ve diğerleri'}.
          </Notice>
        )}
        <div className="flex flex-wrap items-start gap-3">
          {list.status === 'draft' && (
            <FinalizeButton
              eventId={eventId}
              listId={list.id}
              version={list.version}
              missing={list.missing.length}
            />
          )}
          {/* Dosya indirme: sayfa değişmez, tarayıcı Content-Disposition ile kaydeder. */}
          <a href={exportHref} download className={buttonClass('quiet')}>
            CSV indir
          </a>
        </div>
      </section>

      {list.entries.length === 0 ? (
        <EmptyState title="Listede aday yok">
          Puanlaması tamamlanmış başvuru olmadığı için bu listede kimse yok.
        </EmptyState>
      ) : (
        <div className="grid gap-10">
          <CategoryTable eventId={eventId} list={list} category="programmer" entries={programmers} />
          <CategoryTable eventId={eventId} list={list} category="designer" entries={designers} />
        </div>
      )}

      <section aria-labelledby="yeni-liste">
        <h2 id="yeni-liste" className="text-xl font-bold">
          {hasFinal ? 'Düzeltme' : 'Yeni liste'}
        </h2>
        <div className="mt-4">
          <CreateListForm eventId={eventId} hasFinal={hasFinal} />
        </div>
      </section>

      <section aria-labelledby="surumler">
        <h2 id="surumler" className="text-xl font-bold">
          Sürümler
        </h2>
        <div className="mt-4">
          <DataTable label="Liste sürümleri" minWidth="min-w-[40rem]">
            <thead>
              <tr>
                <th scope="col" className={th}>
                  Sürüm
                </th>
                <th scope="col" className={th}>
                  Durum
                </th>
                <th scope="col" className={th}>
                  Asil / Yedek / Ret
                </th>
                <th scope="col" className={th}>
                  Oluşturulma
                </th>
                <th scope="col" className={th}>
                  Gerekçe
                </th>
              </tr>
            </thead>
            <tbody>
              {lists.map((item) => (
                <tr key={item.id}>
                  <th scope="row" className={`${td} font-semibold`}>
                    {item.id === list.id ? (
                      <span aria-current="page">{item.version} (açık)</span>
                    ) : (
                      <Link href={`${base}?liste=${item.id}`} className={textLink}>
                        {item.version}
                      </Link>
                    )}
                  </th>
                  <td className={td}>{STATUS_LABELS[item.status]}</td>
                  <td className={td}>
                    {item.selected} / {item.waitlisted} / {item.rejected}
                  </td>
                  <td className={td}>{formatDateTime(item.createdAt)}</td>
                  <td className={td}>{item.reason ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </DataTable>
        </div>
      </section>
    </div>
  );
}
