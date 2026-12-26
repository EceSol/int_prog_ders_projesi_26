import { z } from 'zod';
import { TASK_STATUSES } from '../statuses.js';
import { blankToNull, hasNoNul, idSchema, NUL_MESSAGE, wholeNumber } from './common.js';
import { amountKurusSchema } from './event-settings.js';
import { dateTimeSchema } from './event-time.js';

export const BUDGET_KINDS = ['income', 'expense'] as const;
export const RESOURCE_KINDS = ['equipment', 'computer', 'workspace'] as const;
export const MAX_RESOURCE_QUANTITY = 1_000_000;

const title = z.string().trim().min(1, 'Bir ad gir').max(120).refine(hasNoNul, NUL_MESSAGE);
const note = z.string().trim().max(2000).refine(hasNoNul, NUL_MESSAGE);
const quantity = wholeNumber(1, MAX_RESOURCE_QUANTITY);
const amount = amountKurusSchema
  .refine((value) => value !== null, 'Bir tutar gir')
  .transform((value) => value!);

export const budgetCategorySchema = z.object({ name: title });
export const budgetItemSchema = z.object({
  kind: z.enum(BUDGET_KINDS),
  categoryId: idSchema,
  description: note.min(1, 'Açıklama gir'),
  plannedKurus: amount,
  actualKurus: amount,
  date: z.iso
    .date()
    .min(10)
    .max(10)
    .refine((value) => value >= '2020-01-01' && value <= '2100-12-31', 'Yıl 2020 ile 2100 arasında olmalı'),
});
export const inventoryResourceSchema = z.object({
  name: title,
  kind: z.enum(RESOURCE_KINDS),
  quantity: wholeNumber(0, MAX_RESOURCE_QUANTITY),
  note: note.default(''),
});
export const resourceAllocationSchema = z.object({
  resourceId: idSchema,
  teamId: idSchema,
  quantity,
  note: note.default(''),
});
export const mealSchema = z.object({
  name: title,
  startsAt: dateTimeSchema,
  headcount: wholeNumber(0, MAX_RESOURCE_QUANTITY),
  menu: note.min(1, 'Menüyü gir'),
  note: note.default(''),
});
export const organizerTaskSchema = z.object({
  title,
  description: note.default(''),
  assigneeRoleId: z.preprocess(blankToNull, idSchema.nullable()).default(null),
  dueAt: dateTimeSchema,
  status: z.enum(TASK_STATUSES).default('todo'),
});

export type BudgetItemInput = z.infer<typeof budgetItemSchema>;
export type InventoryResourceInput = z.infer<typeof inventoryResourceSchema>;
export type ResourceAllocationInput = z.infer<typeof resourceAllocationSchema>;
export type MealInput = z.infer<typeof mealSchema>;
export type OrganizerTaskInput = z.infer<typeof organizerTaskSchema>;

export type BudgetKind = (typeof BUDGET_KINDS)[number];
export type ResourceKind = (typeof RESOURCE_KINDS)[number];
export interface BudgetTotals {
  plannedIncomeKurus: number;
  actualIncomeKurus: number;
  plannedExpenseKurus: number;
  actualExpenseKurus: number;
  plannedBalanceKurus: number;
  actualBalanceKurus: number;
}
export interface BudgetDistribution {
  category: string;
  kind: BudgetKind;
  plannedKurus: number;
  actualKurus: number;
}
export interface BudgetSummary {
  totals: BudgetTotals;
  distribution: BudgetDistribution[];
}
