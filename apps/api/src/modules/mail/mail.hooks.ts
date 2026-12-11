import { Injectable } from '@nestjs/common';
import type { DbOrTx, Tx } from '../../db/client.js';
import type { emailDeliveries } from '../../db/schema/index.js';
import type { MailTemplateKey } from './templates.js';

type Delivery = typeof emailDeliveries.$inferSelect;
export type AcceptedDelivery = Pick<Delivery, 'id' | 'eventId' | 'userId' | 'data'> & {
  /** SMTP sunucusunun e-postayı kabul ettiği an (veritabanı saati). */
  acceptedAt: Date;
};
type AcceptedHook = (tx: Tx, delivery: AcceptedDelivery) => Promise<void>;
/** Gönderimden hemen önce: e-posta artık gitmemeliyse nedenini döner (ör. davet bu arada reddedildi). */
type BeforeSendHook = (db: DbOrTx, delivery: Delivery) => Promise<string | null>;

/**
 * E-posta modülünün başka modüllere açtığı iki an. Modüller kendi şablonları için kaydeder; e-posta modülü
 * onları tanımak zorunda kalmaz.
 * - Gönderimden önce: kuyrukta beklerken geçerliliğini yitiren e-posta hiç gitmez.
 * - SMTP kabul ettikten sonra: örn. davetin onay süresi tam bu anda başlar, gönderilemeyen davette hiç
 *   başlamaz (kabul testi 04). Kanca "kabul edildi" kaydından AYRI bir transaction'da çalışır: kanca hata
 *   verirse kabul kaydı geri alınmaz, modül kendi zamanlı işiyle eksik kalan işi tamamlar.
 */
@Injectable()
export class MailHooks {
  private readonly accepted = new Map<MailTemplateKey, AcceptedHook>();
  private readonly beforeSend = new Map<MailTemplateKey, BeforeSendHook>();

  onAccepted(templates: MailTemplateKey[], hook: AcceptedHook) {
    for (const template of templates) this.accepted.set(template, hook);
  }

  onBeforeSend(templates: MailTemplateKey[], hook: BeforeSendHook) {
    for (const template of templates) this.beforeSend.set(template, hook);
  }

  async runAccepted(tx: Tx, template: string, delivery: AcceptedDelivery) {
    await this.accepted.get(template as MailTemplateKey)?.(tx, delivery);
  }

  async skipReason(db: DbOrTx, delivery: Delivery): Promise<string | null> {
    return (await this.beforeSend.get(delivery.templateKey as MailTemplateKey)?.(db, delivery)) ?? null;
  }
}
