import { MAX_ORDERED_ITEMS, type SponsorInput } from '@gamejam/shared';
import { Inject, Injectable } from '@nestjs/common';
import { and, asc, count, eq, isNull, max } from 'drizzle-orm';
import type { Actor, EventContext } from '../../common/access/access.js';
import { AuditService } from '../../common/audit/audit.service.js';
import { invalidState, notFound } from '../../common/errors/app-error.js';
import { DB, type Db, type Tx } from '../../db/client.js';
import { faqs, files, sponsors } from '../../db/schema/index.js';
import { diffFields } from './changes.js';
import { lockEventForWrite } from './event-lock.js';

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
      // Etkinlik kilitli: iki işlem aynı sırayı üretmez, arşivlenen etkinliğe kayıt eklenmez, sayım güncel kalır.
      await lockEventForWrite(tx, event.id);
      const [last] = await tx
        .select({ value: max(faqs.position), total: count() })
        .from(faqs)
        .where(eq(faqs.eventId, event.id));
      this.requireRoom(last?.total ?? 0, 'soru');
      const [created] = await tx
        .insert(faqs)
        .values({ ...input, eventId: event.id, position: (last?.value ?? -1) + 1 })
        .returning({ id: faqs.id });
      if (!created) throw new Error('SSS kaydı dönmedi');
      return created;
    });
  }

  async updateFaq(event: EventContext, faqId: string, patch: Partial<FaqInput>) {
    await this.db.transaction(async (tx) => {
      await lockEventForWrite(tx, event.id);
      const [updated] = await tx
        .update(faqs)
        .set(patch)
        .where(and(eq(faqs.id, faqId), eq(faqs.eventId, event.id)))
        .returning({ id: faqs.id });
      if (!updated) throw notFound('Soru');
    });
  }

  async deleteFaq(event: EventContext, faqId: string) {
    await this.db.transaction(async (tx) => {
      await lockEventForWrite(tx, event.id);
      const [deleted] = await tx
        .delete(faqs)
        .where(and(eq(faqs.id, faqId), eq(faqs.eventId, event.id)))
        .returning({ id: faqs.id });
      if (!deleted) throw notFound('Soru');
    });
  }

  async reorderFaqs(event: EventContext, requested: string[]) {
    await this.db.transaction(async (tx) => {
      await lockEventForWrite(tx, event.id);
      const current = await tx.select({ id: faqs.id }).from(faqs).where(eq(faqs.eventId, event.id));
      const ids = this.requireSameSet(current, requested);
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
        logoFileId: sponsors.logoFileId,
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
      await lockEventForWrite(tx, event.id);
      const [last] = await tx
        .select({ value: max(sponsors.position), total: count() })
        .from(sponsors)
        .where(eq(sponsors.eventId, event.id));
      this.requireRoom(last?.total ?? 0, 'sponsor');
      await this.requireSponsorLogo(tx, event.id, input.logoFileId);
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
      await lockEventForWrite(tx, event.id);
      const [current] = await tx
        .select()
        .from(sponsors)
        .where(and(eq(sponsors.id, sponsorId), eq(sponsors.eventId, event.id)))
        .for('update');
      if (!current) throw notFound('Sponsor');
      await this.requireSponsorLogo(tx, event.id, patch.logoFileId);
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
      await lockEventForWrite(tx, event.id);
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

  private async requireSponsorLogo(tx: Tx, eventId: string, id?: string | null) {
    if (!id) return;
    const [file] = await tx
      .select({ status: files.status })
      .from(files)
      .where(
        and(
          eq(files.id, id),
          eq(files.eventId, eventId),
          eq(files.purpose, 'sponsor_logo'),
          eq(files.area, 'public'),
          isNull(files.deletedAt),
        ),
      );
    if (!file) throw notFound('Sponsor logosu');
    if (file.status !== 'clean')
      throw invalidState('Sponsor logosunun güvenlik taramasından geçmesi gerekiyor.');
  }

  async reorderSponsors(event: EventContext, requested: string[]) {
    await this.db.transaction(async (tx) => {
      await lockEventForWrite(tx, event.id);
      const current = await tx
        .select({ id: sponsors.id })
        .from(sponsors)
        .where(eq(sponsors.eventId, event.id));
      const ids = this.requireSameSet(current, requested);
      for (const [position, id] of ids.entries()) {
        await tx
          .update(sponsors)
          .set({ position })
          .where(and(eq(sponsors.id, id), eq(sponsors.eventId, event.id)));
      }
    });
  }

  /**
   * Sıralama listesi etkinliğin bütün kayıtlarını bir kez içermeli; başka etkinliğin kimliği girmez.
   * Kimlikler küçük harfe çevrilir: şema büyük harfli UUID'yi de kabul eder, PostgreSQL küçük harfle döndürür.
   * Aynı kayıt iki harf biçiminde yazılırsa (A ve a) çevirmeden sonra tekrar olarak yakalanır.
   */
  private requireSameSet(current: { id: string }[], requested: string[]) {
    const ids = requested.map((id) => id.toLowerCase());
    const known = new Set(current.map((row) => row.id.toLowerCase()));
    if (new Set(ids).size !== ids.length || ids.length !== known.size || ids.some((id) => !known.has(id))) {
      throw invalidState('Sıralama, etkinliğin bütün kayıtlarını içermeli. Sayfayı yenileyip yeniden dene.');
    }
    return ids;
  }

  /** Sıralama isteği bütün kayıtları taşır ve en çok MAX_ORDERED_ITEMS kimlik alır: ekleme de aynı sınırda durur. */
  private requireRoom(total: number, noun: string) {
    if (total >= MAX_ORDERED_ITEMS) {
      throw invalidState(
        `Bir etkinliğe en çok ${MAX_ORDERED_ITEMS} ${noun} eklenebilir. Yenisini eklemeden önce birini sil.`,
      );
    }
  }
}
