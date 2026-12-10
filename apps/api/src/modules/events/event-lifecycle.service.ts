import type { UpdateEventInput } from '@gamejam/shared';
import { Inject, Injectable } from '@nestjs/common';
import { and, eq, sql } from 'drizzle-orm';
import type { Actor, EventContext } from '../../common/access/access.js';
import { AuditService } from '../../common/audit/audit.service.js';
import { conflict, invalidState, notFound } from '../../common/errors/app-error.js';
import { isUniqueViolation } from '../../common/errors/pg-error.js';
import { DB, type Db, type Tx } from '../../db/client.js';
import { events, eventStages } from '../../db/schema/index.js';
import { diffFields } from './changes.js';

/** Etkinliğin bilgileri ve durumu: taslak → yayın → arşiv. Geri dönüş yoktur. */
@Injectable()
export class EventLifecycleService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly audit: AuditService,
  ) {}

  /** Satır kilitlenir: yayın ya da arşiv aynı anda gelse de durum, kontrol edildiği haliyle kalır. */
  private async lock(tx: Tx, eventId: string) {
    const [current] = await tx.select().from(events).where(eq(events.id, eventId)).for('update');
    if (!current) throw notFound('Etkinlik');
    return current;
  }

  async update(actor: Actor, event: EventContext, input: UpdateEventInput) {
    try {
      await this.db.transaction(async (tx) => {
        const current = await this.lock(tx, event.id);
        if (input.slug !== undefined && input.slug !== current.slug && current.status !== 'draft') {
          // Kısa ad herkese açık adresin parçası: yayınlandıktan sonra değişirse paylaşılan bağlantılar kırılır.
          throw invalidState('Kısa ad yalnızca etkinlik taslakken değiştirilebilir.');
        }
        const { changed, before, after, isEmpty } = diffFields(current, input);
        if (isEmpty) return;
        await tx
          .update(events)
          .set({ ...changed, updatedAt: sql`now()` })
          .where(eq(events.id, event.id));
        await this.audit.record(tx, actor, {
          action: 'event.updated',
          entityType: 'event',
          entityId: event.id,
          eventId: event.id,
          details: { before, after },
        });
      });
    } catch (error) {
      if (isUniqueViolation(error, 'events_slug_unique'))
        throw conflict('Bu adres başka bir etkinlikte kullanılıyor.');
      throw error;
    }
  }

  async publish(actor: Actor, event: EventContext) {
    await this.db.transaction(async (tx) => {
      const current = await this.lock(tx, event.id);
      if (current.status !== 'draft') throw invalidState('Yalnızca taslak etkinlik yayınlanabilir.');
      const [application] = await tx
        .select({ startsAt: eventStages.startsAt })
        .from(eventStages)
        .where(and(eq(eventStages.eventId, event.id), eq(eventStages.stage, 'application')));
      if (!application) {
        throw invalidState(
          'Yayınlamadan önce başvuru aşamasının başlangıç ve bitiş tarihlerini gir (Ayarlar → Takvim).',
        );
      }
      await tx
        .update(events)
        .set({ status: 'published', publishedAt: sql`now()`, updatedAt: sql`now()` })
        .where(eq(events.id, event.id));
      await this.audit.record(tx, actor, {
        action: 'event.published',
        entityType: 'event',
        entityId: event.id,
        eventId: event.id,
      });
    });
  }

  async archive(actor: Actor, event: EventContext, reason: string) {
    await this.db.transaction(async (tx) => {
      const current = await this.lock(tx, event.id);
      if (current.status !== 'published') throw invalidState('Yalnızca yayındaki etkinlik arşivlenebilir.');
      await tx
        .update(events)
        .set({ status: 'archived', archivedAt: sql`now()`, updatedAt: sql`now()` })
        .where(eq(events.id, event.id));
      await this.audit.record(tx, actor, {
        action: 'event.archived',
        entityType: 'event',
        entityId: event.id,
        eventId: event.id,
        reason,
      });
    });
  }
}
