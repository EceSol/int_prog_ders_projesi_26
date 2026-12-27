import { Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { QueueService } from '../../common/queue/queue.service.js';
import type { Tx } from '../../db/client.js';
import { emailDeliveries } from '../../db/schema/index.js';
import type { MailTemplateKey } from './templates.js';

export interface MailRequest {
  /** Aynı anahtarla ikinci kez istenen e-posta oluşturulmaz (örn. "activation:<davet kimliği>"). */
  dedupeKey: string;
  template: MailTemplateKey;
  to: { userId: string; email: string };
  eventId?: string;
  data?: Record<string, string | number>;
}

@Injectable()
export class MailService {
  constructor(private readonly queue: QueueService) {}

  /**
   * E-postayı, onu gerektiren işle aynı transaction'da sıraya yazar (outbox).
   * SMTP sunucusu kapalı olsa bile iş tamamlanır; worker e-postayı sonra gönderir.
   */
  async enqueue(tx: Tx, mail: MailRequest): Promise<void> {
    const [delivery] = await tx
      .insert(emailDeliveries)
      .values({
        dedupeKey: mail.dedupeKey,
        templateKey: mail.template,
        userId: mail.to.userId,
        toEmail: mail.to.email,
        eventId: mail.eventId,
        data: mail.data ?? {},
      })
      .onConflictDoNothing({ target: emailDeliveries.dedupeKey })
      .returning({ id: emailDeliveries.id });
    if (delivery) await this.queue.send(tx, 'email.send', { deliveryId: delivery.id });
  }

  /** Gitmemiş kaydı yeniden sıraya koyar. Gönderim öncesi denetim yine çalışır: artık geçersizse gitmez. */
  async requeue(tx: Tx, id: string): Promise<void> {
    await tx
      .update(emailDeliveries)
      .set({ status: 'queued', lastError: null })
      .where(eq(emailDeliveries.id, id));
    await this.queue.send(tx, 'email.send', { deliveryId: id });
  }
}
