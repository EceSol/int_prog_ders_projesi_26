import type { TokenPurpose } from '@gamejam/shared';

export interface MailTemplate {
  /** Panelde gösterilen ad. */
  label: string;
  subject: string;
  body: string;
  /** Şablonda {{ link }} varsa: gönderim anında üretilecek jetonun amacı ve açılacak sayfa. */
  link?: { purpose: TokenPurpose; path: string };
}

/** Varsayılan şablonlar. Konu ve metin panelden değiştirilebilir (email_templates), bağlantı türü değiştirilemez. */
export const MAIL_TEMPLATES = {
  account_activation: {
    label: 'Hesap aktivasyonu',
    subject: 'Game Jam hesabını etkinleştir',
    body: `Merhaba {{ name }},

Senin için bir hesap açıldı. Parolanı belirleyip hesabını etkinleştirmek için bağlantıyı aç:

{{ link }}

Bağlantı 72 saat geçerli ve yalnızca bir kez kullanılabilir.`,
    link: { purpose: 'account_activation', path: '/hesap/etkinlestir' },
  },
  password_reset: {
    label: 'Parola sıfırlama',
    subject: 'Parolanı yenile',
    body: `Merhaba {{ name }},

Yeni parola belirlemek için bağlantıyı aç:

{{ link }}

Bağlantı 30 dakika geçerli ve yalnızca bir kez kullanılabilir. Bu isteği sen yapmadıysan bu e-postayı yok sayabilirsin.`,
    link: { purpose: 'password_reset', path: '/hesap/parola-yenile' },
  },
  applicant_sign_in: {
    label: 'Başvuru girişi',
    subject: 'Başvuruna giriş bağlantın',
    body: `Merhaba,

Başvurunu doldurmak ya da durumunu görmek için bağlantıyı aç:

{{ link }}

Bağlantı 30 dakika geçerli ve yalnızca bir kez kullanılabilir.`,
    link: { purpose: 'applicant_sign_in', path: '/basvuru/giris' },
  },
} as const satisfies Record<string, MailTemplate>;

export type MailTemplateKey = keyof typeof MAIL_TEMPLATES;

export const isMailTemplateKey = (key: string): key is MailTemplateKey => Object.hasOwn(MAIL_TEMPLATES, key);
