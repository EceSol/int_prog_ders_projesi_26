import type { BudgetItemInput } from '@gamejam/shared';
import { Inject, Injectable } from '@nestjs/common';
import { and, eq, ne } from 'drizzle-orm';
import type { Actor } from '../../common/access/access.js';
import { AuditService } from '../../common/audit/audit.service.js';
import { csvDocument, textCell } from '../../common/csv.js';
import { conflict, invalidState, notFound } from '../../common/errors/app-error.js';
import { DB, type Db, type Tx } from '../../db/client.js';
import { budgetCategories, budgetItems } from '../../db/schema/index.js';
import { decimalKurus } from '../earnings/csv.js';
import { lockEventForWrite } from '../events/event-lock.js';
import { readBudget } from './budget-read.js';

const categoryScope = (eventId: string, id: string) =>
  and(eq(budgetCategories.eventId, eventId), eq(budgetCategories.id, id));
const itemScope = (eventId: string, id: string) =>
  and(eq(budgetItems.eventId, eventId), eq(budgetItems.id, id));

@Injectable()
export class BudgetService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly audit: AuditService,
  ) {}

  list(eventId: string) {
    return this.db.transaction((tx) => readBudget(tx, eventId), {
      isolationLevel: 'repeatable read',
      accessMode: 'read only',
    });
  }

  async csv(eventId: string) {
    const { items, totals } = await this.list(eventId);
    const header = ['Tür', 'Kategori', 'Açıklama', 'Tarih', 'Planlanan (TL)', 'Gerçekleşen (TL)'];
    const lines = [header.map((label) => textCell(label)).join(';')];
    for (const item of items) {
      lines.push(
        [
          textCell(item.kind === 'income' ? 'Gelir' : 'Gider'),
          textCell(item.category),
          textCell(item.description),
          textCell(item.date ?? ''),
          decimalKurus(item.plannedKurus),
          decimalKurus(item.actualKurus),
        ].join(';'),
      );
    }
    for (const [label, planned, actual] of [
      ['Toplam gelir', totals.plannedIncomeKurus, totals.actualIncomeKurus],
      ['Toplam gider', totals.plannedExpenseKurus, totals.actualExpenseKurus],
      ['Fark', totals.plannedBalanceKurus, totals.actualBalanceKurus],
    ] as const)
      lines.push([textCell(label), '', '', '', decimalKurus(planned), decimalKurus(actual)].join(';'));
    return csvDocument(lines);
  }

  saveCategory(actor: Actor, eventId: string, name: string, id?: string) {
    return this.db.transaction(async (tx) => {
      await lockEventForWrite(tx, eventId);
      const before = id ? await this.category(tx, eventId, id) : undefined;
      const [duplicate] = await tx
        .select({ id: budgetCategories.id })
        .from(budgetCategories)
        .where(
          and(
            eq(budgetCategories.eventId, eventId),
            eq(budgetCategories.name, name),
            id ? ne(budgetCategories.id, id) : undefined,
          ),
        )
        .limit(1);
      if (duplicate) throw conflict('Bu adla bir bütçe kategorisi var.');
      const [after] = id
        ? await tx.update(budgetCategories).set({ name }).where(categoryScope(eventId, id)).returning()
        : await tx.insert(budgetCategories).values({ eventId, name }).returning();
      if (!after) throw new Error('Bütçe kategorisi kaydı dönmedi');
      await this.audit.record(tx, actor, {
        action: id ? 'budget_category.updated' : 'budget_category.created',
        entityType: 'budget_category',
        entityId: after.id,
        eventId,
        details: { before, after },
      });
      return { id: after.id };
    });
  }

  deleteCategory(actor: Actor, eventId: string, id: string) {
    return this.db.transaction(async (tx) => {
      await lockEventForWrite(tx, eventId);
      const before = await this.category(tx, eventId, id);
      const [item] = await tx
        .select({ id: budgetItems.id })
        .from(budgetItems)
        .where(and(eq(budgetItems.eventId, eventId), eq(budgetItems.categoryId, id)))
        .limit(1);
      if (item) throw invalidState('Kullanılan bütçe kategorisi silinemez.');
      await tx.delete(budgetCategories).where(categoryScope(eventId, id));
      await this.audit.record(tx, actor, {
        action: 'budget_category.deleted',
        entityType: 'budget_category',
        entityId: id,
        eventId,
        details: { before },
      });
    });
  }

  saveItem(actor: Actor, eventId: string, input: BudgetItemInput, id?: string) {
    return this.db.transaction(async (tx) => {
      await lockEventForWrite(tx, eventId);
      const before = id ? await this.item(tx, eventId, id) : undefined;
      await this.category(tx, eventId, input.categoryId);
      const [after] = id
        ? await tx.update(budgetItems).set(input).where(itemScope(eventId, id)).returning()
        : await tx
            .insert(budgetItems)
            .values({ ...input, eventId })
            .returning();
      if (!after) throw new Error('Bütçe kalemi kaydı dönmedi');
      await this.audit.record(tx, actor, {
        action: id ? 'budget_item.updated' : 'budget_item.created',
        entityType: 'budget_item',
        entityId: after.id,
        eventId,
        details: { before, after },
      });
      return { id: after.id };
    });
  }

  deleteItem(actor: Actor, eventId: string, id: string) {
    return this.db.transaction(async (tx) => {
      await lockEventForWrite(tx, eventId);
      const [before] = await tx.delete(budgetItems).where(itemScope(eventId, id)).returning();
      if (!before) throw notFound('Bütçe kalemi');
      await this.audit.record(tx, actor, {
        action: 'budget_item.deleted',
        entityType: 'budget_item',
        entityId: id,
        eventId,
        details: { before },
      });
    });
  }

  private async category(tx: Tx, eventId: string, id: string) {
    const [row] = await tx.select().from(budgetCategories).where(categoryScope(eventId, id));
    if (!row) throw notFound('Bütçe kategorisi');
    return row;
  }

  private async item(tx: Tx, eventId: string, id: string) {
    const [row] = await tx.select().from(budgetItems).where(itemScope(eventId, id));
    if (!row) throw notFound('Bütçe kalemi');
    return row;
  }
}
