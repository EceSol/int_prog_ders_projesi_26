import type { SponsorInput } from '@gamejam/shared';
import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, max } from 'drizzle-orm';
import type { Actor, EventContext } from '../../common/access/access.js';
import { AuditService } from '../../common/audit/audit.service.js';
import { invalidState, notFound } from '../../common/errors/app-error.js';
import { DB, type Db, type Tx } from '../../db/client.js';
import { events, faqs, sponsors } from '../../db/schema/index.js';
import { diffFields } from './changes.js';

type FaqInput = { question: string; answer: string };
type SponsorPatch = Partial<SponsorInput>;

/**
 * Etkinlik sayfasının içeriği: sık sorulan sorular ve sponsorlar.
 * Her sorgu eventId ile sınırlıdır: başka etkinliğin kaydı bu etkinliğin adresiyle bulunamaz.
 */
@Injectable()
export class EventContentService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly audit: AuditService,
  ) {}

  /** Sıra numarası verirken ve sıralarken etkinlik satırı kilitlenir: iki işlem aynı sırayı üretmez. */
  private async lockEvent(tx: Tx, eventId: string) {
    await tx.select({ id: events.id }).from(events).where(eq(events.id, eventId)).for('update');
  }

  // --- SSS ---------------------------------------------------------------------------------

  listFaqs(event: EventContext) {
    return this.db
      .select({ id: faqs.id, question: faqs.question, answer: faqs.answer, position: faqs.position })
      .from(faqs)
      .where(eq(faqs.eventId, event.id))
      .orderBy(asc(faqs.position), asc(faqs.id));
  }

  async createFaq(event: EventContext, input: FaqInput): Promise<{ id: string }> {
    return this.db.transaction(async (tx) => {
      await this.lockEvent(tx, event.id);
      const [last] = await tx
        .select({ value: max(faqs.position) })
        .from(faqs)
        .where(eq(faqs.eventId, event.id));
      const [created] = await tx
        .insert(faqs)
        .values({ ...input, eventId: event.id, position: (last?.value ?? -1) + 1 })
        .returning({ id: faqs.id });
      if (!created) throw new Error('SSS kaydı dönmedi');
      return created;
    });
  }

  async updateFaq(event: EventContext, faqId: string, patch: Partial<FaqInput>) {
    const [updated] = await this.db
      .update(faqs)
      .set(patch)
      .where(and(eq(faqs.id, faqId), eq(faqs.eventId, event.id)))
      .returning({ id: faqs.id });
    if (!updated) throw notFound('Soru');
  }

  async deleteFaq(event: EventContext, faqId: string) {
    const [deleted] = await this.db
      .delete(faqs)
      .where(and(eq(faqs.id, faqId), eq(faqs.eventId, event.id)))
      .returning({ id: faqs.id });
    if (!deleted) throw notFound('Soru');
  }

  async reorderFaqs(event: EventContext, ids: string[]) {
    await this.db.transaction(async (tx) => {
      await this.lockEvent(tx, event.id);
      const current = await tx.select({ id: faqs.id }).from(faqs).where(eq(faqs.eventId, event.id));
      this.requireSameSet(current, ids);
      for (const [position, id] of ids.entries()) {
        await tx
          .update(faqs)
          .set({ position })
          .where(and(eq(faqs.id, id), eq(faqs.eventId, event.id)));
      }
    });
  }

  // --- Sponsorlar --------------------------------------------------------------------------

  /** Tutar ve not yalnızca organizatörün gördüğü bu listede döner; herkese açık sayfaya girmez. */
  listSponsors(event: EventContext) {
    return this.db
      .select({
        id: sponsors.id,
        name: sponsors.name,
        tier: sponsors.tier,
        websiteUrl: sponsors.websiteUrl,
        supportKind: sponsors.supportKind,
        amountKurus: sponsors.amountKurus,
        supportNote: sponsors.supportNote,
        position: sponsors.position,
      })
      .from(sponsors)
      .where(eq(sponsors.eventId, event.id))
      .orderBy(asc(sponsors.position), asc(sponsors.id));
  }

  async createSponsor(actor: Actor, event: EventContext, input: SponsorInput): Promise<{ id: string }> {
    return this.db.transaction(async (tx) => {
      await this.lockEvent(tx, event.id);
      const [last] = await tx
        .select({ value: max(sponsors.position) })
        .from(sponsors)
        .where(eq(sponsors.eventId, event.id));
      const [created] = await tx
        .insert(sponsors)
        .values({ ...input, eventId: event.id, position: (last?.value ?? -1) + 1 })
        .returning({ id: sponsors.id });
      if (!created) throw new Error('Sponsor kaydı dönmedi');
      await this.audit.record(tx, actor, {
        action: 'sponsor.created',
        entityType: 'sponsor',
        entityId: created.id,
        eventId: event.id,
        details: { name: input.name, amountKurus: input.amountKurus },
      });
      return created;
    });
  }

  async updateSponsor(actor: Actor, event: EventContext, sponsorId: string, patch: SponsorPatch) {
    await this.db.transaction(async (tx) => {
      const [current] = await tx
        .select()
        .from(sponsors)
        .where(and(eq(sponsors.id, sponsorId), eq(sponsors.eventId, event.id)))
        .for('update');
      if (!current) throw notFound('Sponsor');
      const { changed, before, after, isEmpty } = diffFields(current, patch);
      if (isEmpty) return;
      await tx
        .update(sponsors)
        .set(changed)
        .where(and(eq(sponsors.id, sponsorId), eq(sponsors.eventId, event.id)));
      await this.audit.record(tx, actor, {
        action: 'sponsor.updated',
        entityType: 'sponsor',
        entityId: sponsorId,
        eventId: event.id,
        details: { before, after },
      });
    });
  }

  async deleteSponsor(actor: Actor, event: EventContext, sponsorId: string) {
    await this.db.transaction(async (tx) => {
      const [deleted] = await tx
        .delete(sponsors)
        .where(and(eq(sponsors.id, sponsorId), eq(sponsors.eventId, event.id)))
        .returning({ id: sponsors.id, name: sponsors.name, amountKurus: sponsors.amountKurus });
      if (!deleted) throw notFound('Sponsor');
      await this.audit.record(tx, actor, {
        action: 'sponsor.deleted',
        entityType: 'sponsor',
        entityId: sponsorId,
        eventId: event.id,
        details: { name: deleted.name, amountKurus: deleted.amountKurus },
      });
    });
  }

  async reorderSponsors(event: EventContext, ids: string[]) {
    await this.db.transaction(async (tx) => {
      await this.lockEvent(tx, event.id);
      const current = await tx
        .select({ id: sponsors.id })
        .from(sponsors)
        .where(eq(sponsors.eventId, event.id));
      this.requireSameSet(current, ids);
      for (const [position, id] of ids.entries()) {
        await tx
          .update(sponsors)
          .set({ position })
          .where(and(eq(sponsors.id, id), eq(sponsors.eventId, event.id)));
      }
    });
  }

  /** Sıralama listesi etkinliğin bütün kayıtlarını bir kez içermeli; başka etkinliğin kimliği girmez. */
  private requireSameSet(current: { id: string }[], ids: string[]) {
    const known = new Set(current.map((row) => row.id));
    if (ids.length !== known.size || ids.some((id) => !known.has(id))) {
      throw invalidState('Sıralama, etkinliğin bütün kayıtlarını içermeli. Sayfayı yenileyip yeniden dene.');
    }
  }
}
