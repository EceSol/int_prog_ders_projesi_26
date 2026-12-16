import { ANNOUNCEMENT_EMAIL_SUBJECT_MAX } from '@gamejam/shared';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { and, eq, isNull, lt, not, or, type SQL, sql } from 'drizzle-orm';
import { Liquid } from 'liquidjs';
import { hasLiveJob, type JobAttempt } from '../../common/queue/queue.service.js';
import { ENV, type Env } from '../../config/env.js';
import { DB, type Db, type DbOrTx } from '../../db/client.js';
import { emailDeliveries, emailTemplates, users } from '../../db/schema/index.js';
import { TokensService } from '../auth/tokens.service.js';
import { MailHooks } from './mail.hooks.js';
import { MailError, MailTransport } from './mail.transport.js';
import { isMailTemplateKey, MAIL_TEMPLATES, type MailTemplate } from './templates.js';

type Delivery = typeof emailDeliveries.$inferSelect;

/** Sıradaki e-postaları gönderir. Yalnızca worker sürecinde çalışır. */
@Injectable()
export class MailProcessor {
  private readonly logger = new Logger(MailProcessor.name);
  /** Panelden yazılan şablon kod çalıştıramaz, dosya okuyamaz; işleme süresi ve belleği sınırlıdır. */
  private readonly liquid = new Liquid({
    templates: {},
    ownPropertyOnly: true,
    parseLimit: 50_000,
    renderLimit: 500,
    memoryLimit: 1_000_000,
  });

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(ENV) private readonly env: Env,
    private readonly tokens: TokensService,
    private readonly transport: MailTransport,
    private readonly hooks: MailHooks,
  ) {}

  async process({ deliveryId }: { deliveryId: string }, attempt: JobAttempt): Promise<void> {
    const delivery = await this.claim(deliveryId);
    if (!delivery) return;
    const { tokenId, failure, skipped, acceptedAt } = await this.deliver(delivery);

    if (skipped) {
      // Kuyrukta beklerken geçerliliğini yitirdi (ör. davet reddedildi): gitmedi, hazırlanan bağlantı da geçersiz.
      if (tokenId) await this.tokens.revoke(this.db, tokenId);
      await this.finish(this.db, delivery.id, { status: 'failed', lastError: skipped });
      return;
    }

    if (!failure && acceptedAt) {
      // Bu yazma başarısız olursa kayıt 'sending' kalır ve "belirsiz"e düşer; giden e-posta yeniden gönderilmez.
      await this.db.transaction(async (tx) => {
        if (tokenId) await this.tokens.supersedeOlder(tx, tokenId);
        await tx
          .update(emailDeliveries)
          .set({ status: 'accepted', acceptedAt, lastError: null })
          .where(eq(emailDeliveries.id, delivery.id));
      });
      // Ayrı transaction: kanca hata verirse "kabul edildi" kaydı geri alınmaz, e-posta yeniden gönderilmez.
      // Eksik kalan iş (ör. davet süresinin başlaması) ilgili modülün zamanlı işinde tamamlanır.
      try {
        await this.db.transaction((tx) =>
          this.hooks.runAccepted(tx, delivery.templateKey, { ...delivery, acceptedAt }),
        );
      } catch (error) {
        this.logger.error({ err: error, deliveryId: delivery.id }, 'E-posta sonrası iş yapılamadı');
      }
      return;
    }

    if (!failure) return;
    const isUncertain = failure.kind === 'uncertain';
    const willRetry = failure.kind === 'temporary' && !attempt.isLast;
    if (tokenId && !isUncertain) await this.tokens.revoke(this.db, tokenId);
    await this.finish(this.db, delivery.id, {
      status: willRetry ? 'queued' : isUncertain ? 'uncertain' : 'failed',
      lastError: failure.message,
    });
    if (willRetry) throw failure; // Kuyruk işi artan aralıklarla yeniden dener.
  }

  /**
   * Worker son denemesinde çökerse kuyruk işi bir daha çağırmaz ve kayıt yarıda kalır. Zamanlı iş bunları kapatır:
   * 'sending' gitmiş olabilir (belirsiz), 'queued' kesinlikle gitmemiştir (başarısız, panelden yeniden gönderilir).
   * Worker uzun süre kapalı kalmışsa işi hâlâ kuyrukta olan kayda dokunulmaz: sırası gelince gönderilir.
   */
  async closeAbandoned(): Promise<void> {
    const close = (from: 'sending' | 'queued', to: 'uncertain' | 'failed', condition?: SQL) =>
      this.db
        .update(emailDeliveries)
        .set({ status: to, lastError: 'Gönderim yarıda kaldı' })
        .where(
          and(
            eq(emailDeliveries.status, from),
            lt(emailDeliveries.updatedAt, sql`now() - interval '30 minutes'`),
            condition,
          ),
        );
    await close('sending', 'uncertain');
    await close('queued', 'failed', not(hasLiveJob('email.send', 'deliveryId', emailDeliveries.id)));
  }

  /** Hazırlar ve gönderir. Hata fırlatmaz: sonucun kaydı gönderimden ayrı ele alınır. */
  private async deliver(
    delivery: Delivery,
  ): Promise<{ tokenId?: string; failure?: MailError; skipped?: string; acceptedAt?: Date }> {
    let tokenId: string | undefined;
    try {
      const link = await this.createLink(delivery);
      tokenId = link?.tokenId;
      const message = await this.render(delivery, link?.url);
      // Kabul anı, süre kararlarının kullandığı veritabanı saatiyle yazılır. Saat gönderimden ÖNCE okunur ve
      // SMTP cevabına kadar geçen süre yerel monoton saatle eklenir: cevaptan sonraki bir sorgu gecikirse kabul
      // anı kaymaz, worker'ın duvar saati ileri/geri olsa da sonuç değişmez. Monoton saat sorgudan ÖNCE başlar:
      // sorgunun gidiş-dönüşü kabul anını erkene çekmez, olsa olsa birkaç milisaniye geç yazar (güvenli yön).
      const started = performance.now();
      const base = await this.databaseNow();
      // Son denetim saatten sonra, SMTP'den hemen önce: hazırlık sırasında davet reddedilmiş ya da süresi dolmuş olabilir.
      const skipped = await this.skipReason(delivery);
      if (skipped) return { tokenId, skipped };
      await this.transport.send({ ...message, to: delivery.toEmail, messageId: this.messageId(delivery) });
      return { tokenId, acceptedAt: new Date(base.getTime() + (performance.now() - started)) };
    } catch (error) {
      if (error instanceof MailError) return { tokenId, failure: error };
      this.logger.error({ err: error, deliveryId: delivery.id }, 'E-posta hazırlanamadı');
      return { tokenId, failure: new MailError('permanent', 'Şablon işlenemedi') };
    }
  }

  private async databaseNow(): Promise<Date> {
    try {
      const result = await this.db.execute<{ ms: number | string }>(
        sql`select extract(epoch from clock_timestamp()) * 1000 as ms`,
      );
      return new Date(Number(result.rows[0]!.ms));
    } catch {
      return new Date(); // E-posta gitti; saat okunamadı diye kayıt "belirsiz"e düşmesin.
    }
  }

  /** Denetim geçici bir hatayla yapılamazsa e-posta kaybolmaz: geçici hata sayılır, iş yeniden denenir. */
  private async skipReason(delivery: Delivery): Promise<string | null> {
    try {
      return await this.hooks.skipReason(this.db, delivery);
    } catch (error) {
      this.logger.warn({ err: error, deliveryId: delivery.id }, 'Gönderim öncesi denetim yapılamadı');
      throw new MailError('temporary', 'Gönderim öncesi denetim yapılamadı');
    }
  }

  /**
   * Gönderimi üstlenir. Kayıt 'sending' durumunda bulunursa önceki worker gönderim sırasında çökmüştür:
   * e-posta gitmiş olabilir, bu yüzden kendiliğinden tekrarlanmaz, panelde "belirsiz" görünür.
   */
  private async claim(id: string): Promise<Delivery | undefined> {
    const [claimed] = await this.db
      .update(emailDeliveries)
      // Zaman veritabanı saatinden: yarıda kalma süresi (closeAbandoned) aynı saatle ölçülür.
      .set({ status: 'sending', attempts: sql`${emailDeliveries.attempts} + 1`, updatedAt: sql`now()` })
      .where(and(eq(emailDeliveries.id, id), eq(emailDeliveries.status, 'queued')))
      .returning();
    if (claimed) return claimed;
    await this.db
      .update(emailDeliveries)
      .set({ status: 'uncertain', lastError: 'Gönderim yarıda kaldı' })
      .where(and(eq(emailDeliveries.id, id), eq(emailDeliveries.status, 'sending')));
    return undefined;
  }

  /** Jeton burada, gönderim anında üretilir: kuyrukta ve e-posta kaydında hiçbir zaman durmaz. */
  private async createLink(delivery: Delivery): Promise<{ tokenId: string; url: string } | undefined> {
    if (!delivery.userId || !isMailTemplateKey(delivery.templateKey)) return undefined;
    const { link }: MailTemplate = MAIL_TEMPLATES[delivery.templateKey];
    if (!link) return undefined;
    const { id, token } = await this.tokens.issue(this.db, delivery.userId, link.purpose);
    // Jeton # sonrasında: tarayıcı bu kısmı sunucuya göndermez, erişim loglarına ve Referer'a düşmez.
    return { tokenId: id, url: `${this.env.APP_URL}${link.path}#${token}` };
  }

  private async render(delivery: Delivery, link?: string): Promise<{ subject: string; text: string }> {
    if (!isMailTemplateKey(delivery.templateKey))
      throw new Error(`Bilinmeyen şablon: ${delivery.templateKey}`);
    const [custom] = await this.db
      .select({ subject: emailTemplates.subject, body: emailTemplates.body })
      .from(emailTemplates)
      .where(
        and(
          eq(emailTemplates.key, delivery.templateKey),
          delivery.eventId
            ? or(eq(emailTemplates.eventId, delivery.eventId), isNull(emailTemplates.eventId))
            : isNull(emailTemplates.eventId),
        ),
      )
      .orderBy(sql`${emailTemplates.eventId} nulls last`)
      .limit(1);
    const template = custom ?? MAIL_TEMPLATES[delivery.templateKey];
    const [user] = delivery.userId
      ? await this.db.select({ name: users.name }).from(users).where(eq(users.id, delivery.userId))
      : [];
    // Başvurudaki ad hesaptaki addan önce gelir: başvuru sahibinin hesabında ad henüz olmayabilir.
    const data = { ...delivery.data, name: delivery.data.name || user?.name || '', link };
    const renderedSubject = String(await this.liquid.parseAndRender(template.subject, data));
    const lineBreaks =
      delivery.templateKey === 'announcement' ? /[\r\n\v\f\u0085\u2028\u2029]+/g : /[\r\n]+/g;
    let subject = renderedSubject.replace(lineBreaks, ' ').trim();
    if (delivery.templateKey === 'announcement') {
      const characters = [...subject];
      if (characters.length > ANNOUNCEMENT_EMAIL_SUBJECT_MAX) {
        subject = characters.slice(0, ANNOUNCEMENT_EMAIL_SUBJECT_MAX - 1).join('') + '…';
      }
    }
    return {
      subject,
      text: String(await this.liquid.parseAndRender(template.body, data)),
    };
  }

  /** Yeniden denemede aynı kimlik kullanılır: alıcı sunucu aynı e-postayı tanıyabilir. */
  private messageId(delivery: Delivery) {
    return `<${delivery.id}@${new URL(this.env.APP_URL).hostname}>`;
  }

  private async finish(db: DbOrTx, id: string, values: Partial<Pick<Delivery, 'status' | 'lastError'>>) {
    await db.update(emailDeliveries).set(values).where(eq(emailDeliveries.id, id));
  }
}
