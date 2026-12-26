import type { BudgetDistribution, BudgetKind, BudgetSummary, EventReport } from '@gamejam/shared';
import { and, asc, desc, eq, isNotNull } from 'drizzle-orm';
import type { DbOrTx } from '../../db/client.js';
import { budgetCategories, budgetItems, sponsors } from '../../db/schema/index.js';
import { earningsByEvent, emptyEarnings } from '../reports/report-counts.js';

export interface BudgetRow {
  id: string;
  source: 'manual' | 'earnings' | 'sponsor';
  categoryId: string | null;
  category: string;
  kind: BudgetKind;
  description: string;
  date: string | null;
  plannedKurus: number;
  actualKurus: number;
}

export async function readBudget(db: DbOrTx, eventId: string, ledger?: EventReport['earnings']) {
  const categories = await db
    .select({ id: budgetCategories.id, name: budgetCategories.name })
    .from(budgetCategories)
    .where(eq(budgetCategories.eventId, eventId))
    .orderBy(asc(budgetCategories.name), asc(budgetCategories.id));
  const manual = await db
    .select({
      id: budgetItems.id,
      categoryId: budgetItems.categoryId,
      category: budgetCategories.name,
      kind: budgetItems.kind,
      description: budgetItems.description,
      date: budgetItems.date,
      plannedKurus: budgetItems.plannedKurus,
      actualKurus: budgetItems.actualKurus,
    })
    .from(budgetItems)
    .innerJoin(
      budgetCategories,
      and(eq(budgetCategories.id, budgetItems.categoryId), eq(budgetCategories.eventId, budgetItems.eventId)),
    )
    .where(eq(budgetItems.eventId, eventId))
    .orderBy(desc(budgetItems.date), asc(budgetItems.id));
  const cash = await db
    .select({ id: sponsors.id, name: sponsors.name, amountKurus: sponsors.amountKurus })
    .from(sponsors)
    .where(
      and(eq(sponsors.eventId, eventId), eq(sponsors.supportKind, 'cash'), isNotNull(sponsors.amountKurus)),
    )
    .orderBy(asc(sponsors.position), asc(sponsors.id));
  const earnings = ledger ?? (await earningsByEvent(db, [eventId])).get(eventId) ?? emptyEarnings();
  const items: BudgetRow[] = [
    ...manual.map((row): BudgetRow => ({ ...row, source: 'manual' })),
    {
      id: 'earnings',
      source: 'earnings',
      categoryId: null,
      category: 'Hakediş',
      kind: 'expense',
      description: 'Eğitmen ve yardımcı maliyeti',
      date: null,
      plannedKurus: earnings.totalKurus,
      actualKurus: earnings.paidKurus,
    },
    ...cash.map((sponsor): BudgetRow => ({
      id: sponsor.id,
      source: 'sponsor',
      categoryId: null,
      category: 'Nakdi sponsor desteği',
      kind: 'income',
      description: sponsor.name,
      date: null,
      plannedKurus: sponsor.amountKurus ?? 0,
      actualKurus: sponsor.amountKurus ?? 0,
    })),
  ];
  return { items, categories, ...summarize(items) };
}

function summarize(items: BudgetRow[]): BudgetSummary {
  let plannedIncomeKurus = 0;
  let actualIncomeKurus = 0;
  let plannedExpenseKurus = 0;
  let actualExpenseKurus = 0;
  const groups = new Map<string, BudgetDistribution>();
  for (const row of items) {
    const { kind, category, plannedKurus, actualKurus } = row;
    if (kind === 'income') {
      plannedIncomeKurus += plannedKurus;
      actualIncomeKurus += actualKurus;
    } else {
      plannedExpenseKurus += plannedKurus;
      actualExpenseKurus += actualKurus;
    }
    const key = (row.categoryId ?? row.source) + ':' + kind;
    const group = groups.get(key) ?? { kind, category, plannedKurus: 0, actualKurus: 0 };
    group.plannedKurus += plannedKurus;
    group.actualKurus += actualKurus;
    groups.set(key, group);
  }
  return {
    totals: {
      plannedIncomeKurus,
      actualIncomeKurus,
      plannedExpenseKurus,
      actualExpenseKurus,
      plannedBalanceKurus: plannedIncomeKurus - plannedExpenseKurus,
      actualBalanceKurus: actualIncomeKurus - actualExpenseKurus,
    },
    distribution: [...groups.values()],
  };
}
