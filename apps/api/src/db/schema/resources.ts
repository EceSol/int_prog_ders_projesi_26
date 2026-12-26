import { BUDGET_KINDS, MAX_RESOURCE_QUANTITY, RESOURCE_KINDS, TASK_STATUSES } from '@gamejam/shared';
import { sql } from 'drizzle-orm';
import { bigint, check, date, index, integer, pgTable, text, unique, uuid } from 'drizzle-orm/pg-core';
import { eventRoles, events } from './events.js';
import { oneOf, pk, sameEvent, ts } from './helpers.js';
import { teams } from './jam.js';

const eventId = () =>
  uuid()
    .notNull()
    .references(() => events.id);

export const budgetCategories = pgTable(
  'budget_categories',
  {
    id: pk(),
    eventId: eventId(),
    name: text().notNull(),
  },
  (t) => [
    unique('budget_categories_event_id_key').on(t.eventId, t.id),
    unique('budget_categories_event_name_key').on(t.eventId, t.name),
    check('budget_categories_name_check', sql`char_length(trim(${t.name})) between 1 and 120`),
  ],
);

export const budgetItems = pgTable(
  'budget_items',
  {
    id: pk(),
    eventId: eventId(),
    categoryId: uuid().notNull(),
    kind: text({ enum: BUDGET_KINDS }).notNull(),
    description: text().notNull(),
    plannedKurus: bigint({ mode: 'number' }).notNull(),
    actualKurus: bigint({ mode: 'number' }).notNull(),
    date: date().notNull(),
  },
  (t) => [
    sameEvent('budget_items_category_fk', t, t.categoryId, budgetCategories),
    index('budget_items_event_category_idx').on(t.eventId, t.categoryId),
    oneOf('budget_items_kind_check', t.kind, BUDGET_KINDS),
    check(
      'budget_items_amount_check',
      sql`${t.plannedKurus} between 0 and 1000000000000 and ${t.actualKurus} between 0 and 1000000000000`,
    ),
    check('budget_items_date_check', sql`${t.date} between '2020-01-01' and '2100-12-31'`),
  ],
);

export const inventoryResources = pgTable(
  'inventory_resources',
  {
    id: pk(),
    eventId: eventId(),
    name: text().notNull(),
    kind: text({ enum: RESOURCE_KINDS }).notNull(),
    quantity: integer().notNull(),
    note: text().notNull().default(''),
  },
  (t) => [
    unique('inventory_resources_event_id_key').on(t.eventId, t.id),
    oneOf('inventory_resources_kind_check', t.kind, RESOURCE_KINDS),
    check(
      'inventory_resources_quantity_check',
      sql`${t.quantity} between 0 and ${sql.raw(String(MAX_RESOURCE_QUANTITY))}`,
    ),
  ],
);

export const resourceAllocations = pgTable(
  'resource_allocations',
  {
    id: pk(),
    eventId: eventId(),
    resourceId: uuid().notNull(),
    teamId: uuid().notNull(),
    quantity: integer().notNull(),
    note: text().notNull().default(''),
    returnedAt: ts(),
  },
  (t) => [
    sameEvent('resource_allocations_resource_fk', t, t.resourceId, inventoryResources),
    sameEvent('resource_allocations_team_fk', t, t.teamId, teams),
    index('resource_allocations_event_resource_idx').on(t.eventId, t.resourceId),
    index('resource_allocations_event_team_idx').on(t.eventId, t.teamId),
    check(
      'resource_allocations_quantity_check',
      sql`${t.quantity} between 1 and ${sql.raw(String(MAX_RESOURCE_QUANTITY))}`,
    ),
  ],
);

export const meals = pgTable(
  'meals',
  {
    id: pk(),
    eventId: eventId(),
    name: text().notNull(),
    startsAt: ts().notNull(),
    headcount: integer().notNull(),
    menu: text().notNull(),
    note: text().notNull().default(''),
  },
  (t) => [
    index('meals_event_starts_idx').on(t.eventId, t.startsAt),
    check(
      'meals_headcount_check',
      sql`${t.headcount} between 0 and ${sql.raw(String(MAX_RESOURCE_QUANTITY))}`,
    ),
  ],
);

export const organizerTasks = pgTable(
  'organizer_tasks',
  {
    id: pk(),
    eventId: eventId(),
    title: text().notNull(),
    description: text().notNull().default(''),
    assigneeRoleId: uuid(),
    dueAt: ts().notNull(),
    status: text({ enum: TASK_STATUSES }).notNull().default('todo'),
  },
  (t) => [
    sameEvent('organizer_tasks_assignee_fk', t, t.assigneeRoleId, eventRoles),
    index('organizer_tasks_event_assignee_idx').on(t.eventId, t.assigneeRoleId),
    oneOf('organizer_tasks_status_check', t.status, TASK_STATUSES),
  ],
);
