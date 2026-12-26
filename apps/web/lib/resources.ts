import type { BudgetKind, BudgetSummary, OrganizerTaskInput, ResourceKind } from '@gamejam/shared';

export const budgetKindLabels: Record<BudgetKind, string> = { income: 'Gelir', expense: 'Gider' };
export const resourceKindLabels: Record<ResourceKind, string> = {
  equipment: 'Ekipman',
  computer: 'Bilgisayar',
  workspace: 'Çalışma alanı',
};

export interface NamedOption {
  id: string;
  name: string;
}
export interface BudgetRow {
  id: string;
  source: 'manual' | 'earnings' | 'sponsor';
  kind: BudgetKind;
  categoryId: string | null;
  category: string;
  description: string;
  plannedKurus: number;
  actualKurus: number;
  date: string | null;
}
export interface BudgetView extends BudgetSummary {
  items: BudgetRow[];
  categories: NamedOption[];
}
export interface InventoryResource extends NamedOption {
  kind: ResourceKind;
  quantity: number;
  note: string;
}
export interface TeamAllocation {
  id: string;
  resourceName: string;
  kind: ResourceKind;
  quantity: number;
  note: string;
  returnedAt: string | null;
}
export interface Allocation extends TeamAllocation {
  resourceId: string;
  teamId: string;
  teamName: string;
}
export interface MealScheduleItem extends NamedOption {
  startsAt: string;
  menu: string;
}
export interface Meal extends MealScheduleItem {
  headcount: number;
  note: string;
}
export interface ResourcesView {
  inventory: InventoryResource[];
  allocations: Allocation[];
  teams: NamedOption[];
  meals: Meal[];
  suggestedHeadcount: number;
}
export interface OrganizerTask extends Omit<OrganizerTaskInput, 'dueAt'> {
  id: string;
  dueAt: string;
  assignee: string | null;
  overdue: boolean;
}
export interface OrganizerTaskView {
  items: OrganizerTask[];
  organizers: NamedOption[];
}

export const selectOptions = (items: NamedOption[]) =>
  items.map(({ id, name }) => ({ value: id, label: name }));
