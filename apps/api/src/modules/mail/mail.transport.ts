import { Inject, Injectable } from '@nestjs/common';
import { createTransport, type Transporter } from 'nodemailer';
import { ENV, type Env } from '../../config/env.js';

export interface OutgoingMail {
  to: string;
  subject: string;
  text: string;
  messageId: string;
}

/** temporary: yeniden dene · permanent: deneme, hata göster · uncertain: gitmiş olabilir, kendiliğinden tekrarlama */
export type MailFailureKind = 'temporary' | 'permanent' | 'uncertain';

export class MailError extends Error {
  constructor(
    readonly kind: MailFailureKind,
    message: string,
  ) {
    super(message);
  }
}

export abstract class MailTransport {
  abstract send(mail: OutgoingMail): Promise<void>;
}

@Injectable()
export class SmtpTransport extends MailTransport {
  private readonly transporter: Transporter;
  private readonly from: string;

  constructor(@Inject(ENV) env: Env) {
    super();
    this.from = env.MAIL_FROM;
    this.transporter = createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_SECURE,
      requireTLS: env.NODE_ENV === 'production' && !env.SMTP_SECURE,
      ...(env.SMTP_USER ? { auth: { user: env.SMTP_USER, pass: env.SMTP_PASSWORD ?? '' } } : {}),
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 20_000,
    });
  }

  async send(mail: OutgoingMail): Promise<void> {
    try {
      await this.transporter.sendMail({ from: this.from, ...mail });
    } catch (error) {
      throw classify(error);
    }
  }
}

function classify(error: unknown): MailError {
  const { responseCode, command, code } = (error ?? {}) as {
    responseCode?: number;
    command?: string;
    code?: string;
  };
  // Sunucunun cevabı e-posta adresi içerebilir; loga ve panele yalnızca kodlar yazılır.
  const summary = `SMTP ${code ?? 'HATA'}${responseCode ? ` ${responseCode}` : ''}${command ? ` (${command})` : ''}`;
  if (responseCode && responseCode >= 500) return new MailError('permanent', summary);
  if (responseCode) return new MailError('temporary', summary);
  // İçerik gönderildikten sonra bağlantı koptuysa sunucu e-postayı almış olabilir.
  if (command === 'DATA') return new MailError('uncertain', summary);
  return new MailError('temporary', summary);
}
