import { Injectable } from '@nestjs/common';
import type { Tx } from '../../db/client.js';
import type { emailDeliveries } from '../../db/schema/index.js';
import type { MailTemplateKey } from './templates.js';

export type AcceptedDelivery = Pick<
  typeof emailDeliveries.$inferSelect,
  'id' | 'eventId' | 'userId' | 'data'
>;
type AcceptedHook = (tx: Tx, delivery: AcceptedDelivery) => Promise<void>;

/**
 * E-posta SMTP sunucusuna kabul ettirildiği anda çalışacak işler. "Kabul edildi" kaydıyla aynı transaction'da
 * yürür: örn. davetin onay süresi tam bu anda başlar, gönderilemeyen davette hiç başlamaz (kabul testi 04).
 * Modüller kendi şablonları için kaydeder; e-posta modülü onları tanımak zorunda kalmaz.
 */
@Injectable()
export class MailHooks {
  private readonly accepted = new Map<MailTemplateKey, AcceptedHook>();

  onAccepted(templates: MailTemplateKey[], hook: AcceptedHook) {
    for (const template of templates) this.accepted.set(template, hook);
  }

  async runAccepted(tx: Tx, template: string, delivery: AcceptedDelivery) {
    await this.accepted.get(template as MailTemplateKey)?.(tx, delivery);
  }
}
