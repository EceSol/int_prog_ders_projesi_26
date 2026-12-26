import type {
  InventoryResourceInput,
  MealInput,
  OrganizerTaskInput,
  ResourceAllocationInput,
} from '@gamejam/shared';
import { Inject, Injectable } from '@nestjs/common';
import { and, asc, count, eq, isNull, ne, sum } from 'drizzle-orm';
import { invalidState, notFound } from '../../common/errors/app-error.js';
import { databaseNow } from '../../common/time.js';
import { DB, type Db, type DbOrTx, type Tx } from '../../db/client.js';
import {
  eventRoles,
  inventoryResources,
  meals,
  organizerTasks,
  participants,
  resourceAllocations,
  teams,
  users,
} from '../../db/schema/index.js';
import { lockEventForWrite } from '../events/event-lock.js';
import { workspaceTeam } from '../teams/workspace-scope.js';

const resourceScope = (eventId: string, id: string) =>
  and(eq(inventoryResources.eventId, eventId), eq(inventoryResources.id, id));
const allocationScope = (eventId: string, id: string) =>
  and(eq(resourceAllocations.eventId, eventId), eq(resourceAllocations.id, id));
const mealScope = (eventId: string, id: string) => and(eq(meals.eventId, eventId), eq(meals.id, id));
const taskScope = (eventId: string, id: string) =>
  and(eq(organizerTasks.eventId, eventId), eq(organizerTasks.id, id));
const snapshot = { isolationLevel: 'repeatable read', accessMode: 'read only' } as const;

@Injectable()
export class ResourcesService {
  constructor(@Inject(DB) private readonly db: Db) {}

  list(eventId: string) {
    return this.db.transaction(async (tx) => {
      const inventory = await tx
        .select()
        .from(inventoryResources)
        .where(eq(inventoryResources.eventId, eventId))
        .orderBy(asc(inventoryResources.name), asc(inventoryResources.id));
      const allocations = await this.allocations(tx, eventId);
      const teamOptions = await tx
        .select({ id: teams.id, name: teams.name })
        .from(teams)
        .where(eq(teams.eventId, eventId))
        .orderBy(asc(teams.name), asc(teams.id));
      const catering = await tx
        .select()
        .from(meals)
        .where(eq(meals.eventId, eventId))
        .orderBy(asc(meals.startsAt), asc(meals.id));
      const [headcount] = await tx
        .select({ total: count() })
        .from(participants)
        .where(and(eq(participants.eventId, eventId), eq(participants.status, 'active')));
      return {
        inventory,
        allocations,
        teams: teamOptions,
        meals: catering,
        suggestedHeadcount: headcount?.total ?? 0,
      };
    }, snapshot);
  }

  teamAllocations(eventId: string, userId: string) {
    return this.db.transaction(async (tx) => {
      const teamId = await workspaceTeam(tx, eventId, userId);
      const rows = await this.allocations(tx, eventId, teamId);
      return rows.map(({ id, resourceName, kind, quantity, note, returnedAt }) => ({
        id,
        resourceName,
        kind,
        quantity,
        note,
        returnedAt,
      }));
    }, snapshot);
  }

  private allocations(db: DbOrTx, eventId: string, teamId?: string) {
    return db
      .select({
        id: resourceAllocations.id,
        resourceId: resourceAllocations.resourceId,
        resourceName: inventoryResources.name,
        kind: inventoryResources.kind,
        teamId: resourceAllocations.teamId,
        teamName: teams.name,
        quantity: resourceAllocations.quantity,
        note: resourceAllocations.note,
        returnedAt: resourceAllocations.returnedAt,
      })
      .from(resourceAllocations)
      .innerJoin(inventoryResources, eq(inventoryResources.id, resourceAllocations.resourceId))
      .innerJoin(teams, eq(teams.id, resourceAllocations.teamId))
      .where(
        and(
          eq(resourceAllocations.eventId, eventId),
          teamId ? eq(resourceAllocations.teamId, teamId) : undefined,
        ),
      )
      .orderBy(
        asc(resourceAllocations.returnedAt),
        asc(inventoryResources.name),
        asc(resourceAllocations.id),
      );
  }

  saveResource(eventId: string, input: InventoryResourceInput, id?: string) {
    return this.db.transaction(async (tx) => {
      await lockEventForWrite(tx, eventId);
      if (id) {
        await this.resource(tx, eventId, id);
        const allocated = await this.openQuantity(tx, eventId, id);
        if (input.quantity < allocated)
          throw invalidState('Kaynak adedi açık tahsislerin altına düşürülemez.');
      }
      const [row] = id
        ? await tx
            .update(inventoryResources)
            .set(input)
            .where(resourceScope(eventId, id))
            .returning({ id: inventoryResources.id })
        : await tx
            .insert(inventoryResources)
            .values({ ...input, eventId })
            .returning({ id: inventoryResources.id });
      if (!row) throw new Error('Kaynak kaydı dönmedi');
      return row;
    });
  }

  deleteResource(eventId: string, id: string) {
    return this.db.transaction(async (tx) => {
      await lockEventForWrite(tx, eventId);
      await this.resource(tx, eventId, id);
      const [allocation] = await tx
        .select({ id: resourceAllocations.id })
        .from(resourceAllocations)
        .where(and(eq(resourceAllocations.eventId, eventId), eq(resourceAllocations.resourceId, id)))
        .limit(1);
      if (allocation) throw invalidState('Tahsis kaydı olan kaynak silinemez.');
      await tx.delete(inventoryResources).where(resourceScope(eventId, id));
    });
  }

  saveAllocation(eventId: string, input: ResourceAllocationInput, id?: string) {
    return this.db.transaction(async (tx) => {
      // Her tahsis, iade ve adet değişikliği açık toplam okunmadan önce aynı etkinlik satırını kilitler.
      await lockEventForWrite(tx, eventId);
      if (id) await this.openAllocation(tx, eventId, id);
      const resource = await this.resource(tx, eventId, input.resourceId);
      const [team] = await tx
        .select({ id: teams.id })
        .from(teams)
        .where(and(eq(teams.eventId, eventId), eq(teams.id, input.teamId)));
      if (!team) throw notFound('Takım');
      const allocated = await this.openQuantity(tx, eventId, resource.id, id);
      if (allocated + input.quantity > resource.quantity)
        throw invalidState('Bu kaynakta yeterli boş adet yok.');
      const [row] = id
        ? await tx
            .update(resourceAllocations)
            .set(input)
            .where(allocationScope(eventId, id))
            .returning({ id: resourceAllocations.id })
        : await tx
            .insert(resourceAllocations)
            .values({ ...input, eventId })
            .returning({ id: resourceAllocations.id });
      if (!row) throw new Error('Tahsis kaydı dönmedi');
      return row;
    });
  }

  returnAllocation(eventId: string, id: string) {
    return this.db.transaction(async (tx) => {
      await lockEventForWrite(tx, eventId);
      await this.openAllocation(tx, eventId, id);
      await tx
        .update(resourceAllocations)
        .set({ returnedAt: await databaseNow(tx) })
        .where(allocationScope(eventId, id));
    });
  }

  private async resource(tx: Tx, eventId: string, id: string) {
    const [resource] = await tx.select().from(inventoryResources).where(resourceScope(eventId, id));
    if (!resource) throw notFound('Kaynak');
    return resource;
  }

  private async openAllocation(tx: Tx, eventId: string, id: string) {
    const [row] = await tx
      .select({ returnedAt: resourceAllocations.returnedAt })
      .from(resourceAllocations)
      .where(allocationScope(eventId, id));
    if (!row) throw notFound('Tahsis');
    if (row.returnedAt) throw invalidState('Bu tahsis iade edilmiş.');
    return row;
  }

  private async openQuantity(tx: Tx, eventId: string, resourceId: string, exceptId?: string) {
    const [row] = await tx
      .select({ total: sum(resourceAllocations.quantity).mapWith(Number) })
      .from(resourceAllocations)
      .where(
        and(
          eq(resourceAllocations.eventId, eventId),
          eq(resourceAllocations.resourceId, resourceId),
          isNull(resourceAllocations.returnedAt),
          exceptId ? ne(resourceAllocations.id, exceptId) : undefined,
        ),
      );
    return row?.total ?? 0;
  }

  mealSchedule(eventId: string) {
    return this.db
      .select({ id: meals.id, name: meals.name, startsAt: meals.startsAt, menu: meals.menu })
      .from(meals)
      .where(eq(meals.eventId, eventId))
      .orderBy(asc(meals.startsAt), asc(meals.id));
  }

  saveMeal(eventId: string, input: MealInput, id?: string) {
    return this.db.transaction(async (tx) => {
      await lockEventForWrite(tx, eventId);
      const [row] = id
        ? await tx.update(meals).set(input).where(mealScope(eventId, id)).returning({ id: meals.id })
        : await tx
            .insert(meals)
            .values({ ...input, eventId })
            .returning({ id: meals.id });
      if (!row) throw notFound('Öğün');
      return row;
    });
  }

  deleteMeal(eventId: string, id: string) {
    return this.db.transaction(async (tx) => {
      await lockEventForWrite(tx, eventId);
      const [row] = await tx.delete(meals).where(mealScope(eventId, id)).returning({ id: meals.id });
      if (!row) throw notFound('Öğün');
    });
  }

  tasks(eventId: string) {
    return this.db.transaction(async (tx) => {
      const now = await databaseNow(tx);
      const organizers = await tx
        .select({ id: eventRoles.id, name: users.name })
        .from(eventRoles)
        .innerJoin(users, eq(users.id, eventRoles.userId))
        .where(and(eq(eventRoles.eventId, eventId), eq(eventRoles.role, 'organizer')))
        .orderBy(asc(users.name), asc(eventRoles.id));
      const byRole = new Map(organizers.map((person) => [person.id, person]));
      const tasks = await tx
        .select()
        .from(organizerTasks)
        .where(eq(organizerTasks.eventId, eventId))
        .orderBy(asc(organizerTasks.dueAt), asc(organizerTasks.id));
      return {
        organizers,
        items: tasks.map((task) => ({
          ...task,
          assignee: task.assigneeRoleId ? (byRole.get(task.assigneeRoleId)?.name ?? null) : null,
          overdue: task.status !== 'done' && task.dueAt < now,
        })),
      };
    }, snapshot);
  }

  saveTask(eventId: string, input: OrganizerTaskInput, id?: string) {
    return this.db.transaction(async (tx) => {
      await lockEventForWrite(tx, eventId);
      if (id) {
        const [task] = await tx
          .select({ id: organizerTasks.id })
          .from(organizerTasks)
          .where(taskScope(eventId, id));
        if (!task) throw notFound('Görev');
      }
      if (input.assigneeRoleId) {
        const [role] = await tx
          .select({ id: eventRoles.id })
          .from(eventRoles)
          .where(
            and(
              eq(eventRoles.id, input.assigneeRoleId),
              eq(eventRoles.eventId, eventId),
              eq(eventRoles.role, 'organizer'),
            ),
          );
        if (!role) throw notFound('Organizatör');
      }
      const [row] = id
        ? await tx
            .update(organizerTasks)
            .set(input)
            .where(taskScope(eventId, id))
            .returning({ id: organizerTasks.id })
        : await tx
            .insert(organizerTasks)
            .values({ ...input, eventId })
            .returning({ id: organizerTasks.id });
      if (!row) throw new Error('Görev kaydı dönmedi');
      return row;
    });
  }

  deleteTask(eventId: string, id: string) {
    return this.db.transaction(async (tx) => {
      await lockEventForWrite(tx, eventId);
      const [row] = await tx
        .delete(organizerTasks)
        .where(taskScope(eventId, id))
        .returning({ id: organizerTasks.id });
      if (!row) throw notFound('Görev');
    });
  }
}
