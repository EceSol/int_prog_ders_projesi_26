import { Inject, Injectable, Logger } from '@nestjs/common';
import { and, eq, isNull, or, sql } from 'drizzle-orm';
import { Liquid } from 'liquidjs';
import type { JobAttempt } from '../../common/queue/queue.service.js';
import { ENV, type Env } from '../../config/env.js';
import { DB, type Db } from '../../db/client.js';
import { emailDeliveries, emailTemplates, users } from '../../db/schema/index.js';
import { TokensService } from '../auth/tokens.service.js';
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
  ) {}

  async process({ deliveryId }: { deliveryId: string }, attempt: JobAttempt): Promise<void> {
    const delivery = await this.claim(deliveryId);
    if (!delivery) return;
    try {
      const message = await this.render(delivery);
      await this.transport.send({ ...message, to: delivery.toEmail, messageId: this.messageId(delivery) });
      await this.finish(delivery.id, { status: 'accepted', acceptedAt: new Date(), lastError: null });
    } catch (error) {
      const failure = error instanceof MailError ? error : new MailError('permanent', 'Şablon işlenemedi');
      if (!(error instanceof MailError))
        this.logger.error({ err: error, deliveryId }, 'E-posta hazırlanamadı');
      const willRetry = failure.kind === 'temporary' && !attempt.isLast;
      await this.finish(delivery.id, {
        status: willRetry ? 'queued' : failure.kind === 'uncertain' ? 'uncertain' : 'failed',
        lastError: failure.message,
      });
      if (willRetry) throw failure; // Kuyruk işi artan aralıklarla yeniden dener.
    }
  }

  /**
   * Gönderimi üstlenir. Kayıt 'sending' durumunda bulunursa önceki worker gönderim sırasında çökmüştür:
   * e-posta gitmiş olabilir, bu yüzden kendiliğinden tekrarlanmaz, panelde "belirsiz" görünür.
   */
  private async claim(id: string): Promise<Delivery | undefined> {
    const [claimed] = await this.db
      .update(emailDeliveries)
      .set({ status: 'sending', attempts: sql`${emailDeliveries.attempts} + 1` })
      .where(and(eq(emailDeliveries.id, id), eq(emailDeliveries.status, 'queued')))
      .returning();
    if (claimed) return claimed;
    await this.db
      .update(emailDeliveries)
      .set({ status: 'uncertain', lastError: 'Gönderim yarıda kaldı' })
      .where(and(eq(emailDeliveries.id, id), eq(emailDeliveries.status, 'sending')));
    return undefined;
  }

  private async render(delivery: Delivery): Promise<{ subject: string; text: string }> {
    if (!isMailTemplateKey(delivery.templateKey))
      throw new Error(`Bilinmeyen şablon: ${delivery.templateKey}`);
    const defaults: MailTemplate = MAIL_TEMPLATES[delivery.templateKey];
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
    const template = custom ?? defaults;
    const data: Record<string, unknown> = { ...delivery.data };

    if (delivery.userId) {
      const userId = delivery.userId;
      const [user] = await this.db.select({ name: users.name }).from(users).where(eq(users.id, userId));
      data.name = user?.name ?? '';
      const link = defaults.link;
      if (link) {
        // Jeton burada, gönderim anında üretilir: kuyrukta ve e-posta kaydında hiçbir zaman durmaz.
        const token = await this.db.transaction((tx) => this.tokens.issue(tx, userId, link.purpose));
        // Jeton # sonrasında: tarayıcı bu kısmı sunucuya göndermez, erişim loglarına ve Referer'a düşmez.
        data.link = `${this.env.APP_URL}${link.path}#${token}`;
      }
    }
    const subject = String(await this.liquid.parseAndRender(template.subject, data));
    return {
      subject: subject.replace(/[\r\n]+/g, ' ').trim(),
      text: String(await this.liquid.parseAndRender(template.body, data)),
    };
  }

  /** Yeniden denemede aynı kimlik kullanılır: alıcı sunucu aynı e-postayı tanıyabilir. */
  private messageId(delivery: Delivery) {
    return `<${delivery.id}@${new URL(this.env.APP_URL).hostname}>`;
  }

  private async finish(id: string, values: Partial<Pick<Delivery, 'status' | 'acceptedAt' | 'lastError'>>) {
    await this.db.update(emailDeliveries).set(values).where(eq(emailDeliveries.id, id));
  }
}
