import type { UpdateEventInput } from '@gamejam/shared';
import { Inject, Injectable } from '@nestjs/common';
import { and, eq, max, sql } from 'drizzle-orm';
import type { Actor, EventContext } from '../../common/access/access.js';
import { AuditService } from '../../common/audit/audit.service.js';
import { conflict, invalidState } from '../../common/errors/app-error.js';
import { isUniqueViolation } from '../../common/errors/pg-error.js';
import { DB, type Db } from '../../db/client.js';
import { eventArchives, events, eventStages } from '../../db/schema/index.js';
import { diffFields } from './changes.js';
import { lockEvent, lockEventForWrite } from './event-lock.js';
import { EventSiteService } from './event-site.service.js';

/** Etkinliğin bilgileri ve durumu: taslak → yayın → arşiv. Geri dönüş yoktur. */
@Injectable()
export class EventLifecycleService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly audit: AuditService,
    private readonly site: EventSiteService,
  ) {}

  async update(actor: Actor, event: EventContext, input: UpdateEventInput) {
    try {
      await this.db.transaction(async (tx) => {
        // Satır kilitlenir ve durum yeniden okunur: yayın ya da arşiv aynı anda gelse de kontrol edilen hal geçerli kalır.
        const current = await lockEventForWrite(tx, event.id);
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
      const current = await lockEvent(tx, event.id);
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
      // Başka yazma işlemleriyle aynı kilit: arşivleme, yarım kalmış bir yazmanın ortasına girmez.
      const current = await lockEvent(tx, event.id);
      if (current.status !== 'published') throw invalidState('Yalnızca yayındaki etkinlik arşivlenebilir.');
      await tx
        .update(events)
        .set({ status: 'archived', archivedAt: sql`now()`, updatedAt: sql`now()` })
        .where(eq(events.id, event.id));

      // Herkese açık sayfanın o anki hali, aynı transaction'da değişmez kayıt olarak saklanır: arşiv sayfası bundan sunulur,
      // sonradan değişen kayıtlar tarihi sayfayı değiştirmez. Kişi adları görüntüye girmez (bkz. EventSiteService.getPublic).
      const snapshot = await this.site.buildArchiveSnapshot(tx, event.id);
      const [latest] = await tx
        .select({ value: max(eventArchives.version) })
        .from(eventArchives)
        .where(eq(eventArchives.eventId, event.id));
      await tx.insert(eventArchives).values({
        eventId: event.id,
        version: (latest?.value ?? 0) + 1,
        snapshot,
        createdBy: actor.userId,
      });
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
