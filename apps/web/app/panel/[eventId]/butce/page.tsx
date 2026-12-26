import { budgetMetrics, formatReportMetric } from '@gamejam/shared';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { buttonClass, EmptyState } from '@/components/ui';
import { formatKurus } from '@/lib/money';
import { budgetKindLabels, type BudgetView } from '@/lib/resources';
import { getJson, getPanelEvent } from '@/lib/server-api';
import { formatDate } from '@/lib/time';
import { DataTable, td, th } from '../kabul/_parts';
import { WorkspaceReadError } from '../takimim/workspace-parts';
import { BudgetItemForm, CategoryForm } from './budget-forms';

export const metadata: Metadata = { title: 'Bütçe' };

export default async function BudgetPage({ params }: { params: Promise<{ eventId: string }> }) {
  const event = await getPanelEvent((await params).eventId);
  if (!event) notFound();
  const base = `/events/${event.id}/budget`;
  const result = await getJson<BudgetView>(base);
  const editable = event.status !== 'archived';
  return (
    <div className="grid min-w-0 gap-8">
      <h1 className="text-3xl font-bold tracking-tight">Bütçe</h1>
      {result.kind === 'ok' ? (
        <BudgetContent base={base} budget={result.data} editable={editable} />
      ) : (
        <WorkspaceReadError kind={result.kind} />
      )}
    </div>
  );
}

function BudgetContent({ base, budget, editable }: { base: string; budget: BudgetView; editable: boolean }) {
  const { categories, items, totals, distribution } = budget;
  const usedCategories = new Set(items.map(({ categoryId }) => categoryId));
  return (
    <>
      <section aria-labelledby="butce-ozeti" className="grid min-w-0 gap-4">
        <h2 id="butce-ozeti" className="text-xl font-bold">
          Bütçe özeti
        </h2>
        <dl className="grid gap-3 rounded-control border border-line p-3 sm:grid-cols-2">
          {budgetMetrics(totals).map((metric) => (
            <div key={metric.label} className="flex flex-wrap items-baseline justify-between gap-x-3">
              <dt className="text-ink-soft">{metric.label}</dt>
              <dd className="font-semibold tabular-nums">{formatReportMetric(metric)}</dd>
            </div>
          ))}
        </dl>
        <a href={`/api${base}.csv`} className={`${buttonClass('quiet')} justify-self-start`}>
          Maliyet raporunu indir (CSV)
        </a>
      </section>
      <section aria-labelledby="butce-kalemleri" className="grid min-w-0 gap-4">
        <h2 id="butce-kalemleri" className="text-xl font-bold">
          Bütçe kalemleri
        </h2>
        {editable &&
          (categories.length > 0 ? (
            <BudgetItemForm base={base} categories={categories} />
          ) : (
            <p className="text-ink-soft">Kalem eklemek için önce bir bütçe kategorisi oluştur.</p>
          ))}
        <DataTable label="Bütçe kalemleri">
          <thead>
            <tr>
              <th scope="col" className={th}>
                Açıklama
              </th>
              <th scope="col" className={th}>
                Tür ve kategori
              </th>
              <th scope="col" className={th}>
                Planlanan
              </th>
              <th scope="col" className={th}>
                Gerçekleşen
              </th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr key={item.source + item.id}>
                <th scope="row" className={`${td} w-1/3 font-normal`}>
                  <p className="font-semibold whitespace-pre-wrap wrap-anywhere">{item.description}</p>
                  {item.date && (
                    <time className="text-ink-soft" dateTime={item.date}>
                      {formatDate(item.date)}
                    </time>
                  )}
                  {item.source !== 'manual' && <p className="text-ink-soft">Kaynak kaydından</p>}
                  {editable && item.source === 'manual' && (
                    <div className="mt-2">
                      <BudgetItemForm base={base} categories={categories} item={item} />
                    </div>
                  )}
                </th>
                <td className={`${td} max-w-48 wrap-anywhere`}>
                  {budgetKindLabels[item.kind]} · {item.category}
                </td>
                <td className={td}>{formatKurus(item.plannedKurus)}</td>
                <td className={td}>{formatKurus(item.actualKurus)}</td>
              </tr>
            ))}
          </tbody>
        </DataTable>
      </section>
      <section aria-labelledby="butce-dagilimi" className="grid min-w-0 gap-4">
        <h2 id="butce-dagilimi" className="text-xl font-bold">
          Kategori dağılımı
        </h2>
        <DataTable label="Kategori dağılımı" minWidth="min-w-[24rem]">
          <thead>
            <tr>
              <th scope="col" className={th}>
                Kategori
              </th>
              <th scope="col" className={th}>
                Tür
              </th>
              <th scope="col" className={th}>
                Planlanan
              </th>
              <th scope="col" className={th}>
                Gerçekleşen
              </th>
            </tr>
          </thead>
          <tbody>
            {distribution.map((row, index) => (
              <tr key={index}>
                <th scope="row" className={`${td} max-w-48 font-medium wrap-anywhere`}>
                  {row.category}
                </th>
                <td className={td}>{budgetKindLabels[row.kind]}</td>
                <td className={td}>{formatKurus(row.plannedKurus)}</td>
                <td className={td}>{formatKurus(row.actualKurus)}</td>
              </tr>
            ))}
          </tbody>
        </DataTable>
      </section>
      <section aria-labelledby="butce-kategorileri" className="grid min-w-0 gap-4">
        <h2 id="butce-kategorileri" className="text-xl font-bold">
          Bütçe kategorileri
        </h2>
        {editable && <CategoryForm base={base} />}
        {categories.length === 0 ? (
          <EmptyState title="Henüz kategori yok" />
        ) : (
          <ul className="grid max-w-xl divide-y divide-line">
            {categories.map((category) => (
              <li key={category.id} className="grid min-w-0 gap-2 py-3">
                <p className="font-semibold wrap-anywhere">{category.name}</p>
                {editable && (
                  <CategoryForm base={base} category={category} used={usedCategories.has(category.id)} />
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
