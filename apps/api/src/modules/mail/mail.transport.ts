import { Inject, Injectable } from '@nestjs/common';
import { Readable } from 'node:stream';
import MailComposer from 'nodemailer/lib/mail-composer';
import SMTPConnection from 'nodemailer/lib/smtp-connection';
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

/**
 * SMTP'yi nodemailer'ın hazır taşıyıcısıyla değil, bağlantı sınıfıyla adım adım yürütür: bağlantı koptuğunda
 * içeriğin gönderilmeye başlanıp başlanmadığını bilmek gerekir. Hazır taşıyıcı ikisini de aynı hatayla bildirir.
 */
@Injectable()
export class SmtpTransport extends MailTransport {
  private readonly options: SMTPConnection.Options;
  private readonly credentials: SMTPConnection.AuthenticationCredentials | undefined;
  private readonly from: string;

  constructor(@Inject(ENV) env: Env) {
    super();
    this.from = env.MAIL_FROM;
    this.options = {
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_SECURE,
      requireTLS: env.SMTP_REQUIRE_TLS ?? (env.NODE_ENV === 'production' && !env.SMTP_SECURE),
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 20_000,
    };
    if (env.SMTP_USER) {
      this.credentials = { credentials: { user: env.SMTP_USER, pass: env.SMTP_PASSWORD ?? '' } };
    }
  }

  async send(mail: OutgoingMail): Promise<void> {
    const message = new MailComposer({ from: this.from, ...mail }).compile();
    const content = await message.build();
    const connection = new SMTPConnection(this.options);
    let stage: Stage = 'connect';
    // İçerik ancak sunucu alıcıyı ve DATA komutunu kabul edince okunur; okunmadıysa e-posta gitmiş olamaz.
    const body = Readable.from(
      (function* () {
        stage = 'content';
        yield content;
      })(),
    );
    try {
      await new Promise<void>((resolve, reject) => {
        const settle = (error?: Error | null) => (error ? reject(error) : resolve());
        const submit = () => {
          stage = 'envelope';
          connection.send(message.getEnvelope(), body, settle);
        };
        connection.on('error', reject);
        connection.on('end', () => reject(new Error('Bağlantı kapandı')));
        const submitUnless = (error?: Error | null) => (error ? reject(error) : submit());
        connection.connect((error) => {
          if (error || !this.credentials) submitUnless(error);
          else connection.login(this.credentials, submitUnless);
        });
      });
      connection.quit();
    } catch (error) {
      connection.close();
      throw classify(error, stage);
    }
  }
}

type Stage = 'connect' | 'envelope' | 'content';

function classify(error: unknown, stage: Stage): MailError {
  const { responseCode, code } = (error ?? {}) as { responseCode?: number; code?: string };
  // Sunucunun cevabı e-posta adresi içerebilir; loga ve panele yalnızca kodlar yazılır.
  const summary = ['SMTP', code ?? 'HATA', responseCode].filter(Boolean).join(' ');
  // Bağlantı ya da giriş aşaması: yanlış parola bile düzeltilebilir, kayıt kaybolmaz.
  if (stage === 'connect') return new MailError('temporary', summary);
  if (responseCode) return new MailError(responseCode >= 500 ? 'permanent' : 'temporary', summary);
  if (code === 'EENVELOPE') return new MailError('permanent', summary); // Adres geçersiz, gönderim başlamadı.
  // Sunucu cevap vermeden bağlantı koptu. İçerik gitmeye başladıysa e-postayı almış olabilir.
  return new MailError(stage === 'content' ? 'uncertain' : 'temporary', summary);
}
