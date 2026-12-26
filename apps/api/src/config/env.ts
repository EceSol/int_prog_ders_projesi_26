import { z } from 'zod';

const booleanFlag = z.enum(['true', 'false']).transform((value) => value === 'true');

/** Ortam değişkenleri. Eksik ya da hatalı ayarla uygulama hiç başlamaz. */
const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().default(3001),
    DATABASE_URL: z.string().startsWith('postgres'),
    /** Tarayıcının gördüğü adres. Çerez, Origin kontrolü ve e-posta bağlantıları bunu kullanır. */
    APP_URL: z.url().transform((value) => new URL(value).origin),
    /** X-Forwarded-For başlığına güvenilen ağlar (Express "trust proxy" biçiminde). Docker ağında: uniquelocal */
    TRUST_PROXY: z.string().default('loopback'),
    AUTH_SECRET: z.string().min(32, 'AUTH_SECRET en az 32 karakter olmalı'),
    SMTP_HOST: z.string().default('localhost'),
    SMTP_PORT: z.coerce.number().int().default(1025),
    SMTP_SECURE: booleanFlag.default(false),
    /**
     * STARTTLS zorunlu mu. Verilmezse üretimde (SMTP_SECURE kapalıyken) zorunludur. Aynı Docker ağındaki Mailpit
     * STARTTLS bilmez ve trafik makineden çıkmaz: yalnızca orada false verilir.
     */
    SMTP_REQUIRE_TLS: booleanFlag.optional(),
    SMTP_USER: z.string().optional(),
    SMTP_PASSWORD: z.string().optional(),
    MAIL_FROM: z.string().default('Game Jam <no-reply@localhost>'),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
    /** GitHub'a yalnızca bu sabit adresten gidilir; kullanıcıdan gelen hiçbir değer adrese karışmaz. */
    GITHUB_API_URL: z
      .url()
      .default('https://api.github.com')
      .transform((value) => value.replace(/\/+$/, '')),
    /** İsteğe bağlı. Verilirse GitHub'ın istek sınırı yükselir; yalnızca GITHUB_API_URL adresine gönderilir. */
    GITHUB_TOKEN: z.string().optional(),
    /** Yüklenen dosyaların klasörü. Web sunucusunun sunduğu klasörlerin dışında olmalı. */
    STORAGE_DIR: z.string().default('./storage'),
    /** Etkinlik arşivlendikten kaç gün sonra başvuruların kişisel ayrıntıları ve transkriptleri silinir. */
    RETENTION_DAYS: z.coerce.number().int().min(30).default(365),
    CLAMAV_HOST: z.string().default('localhost'),
    CLAMAV_PORT: z.coerce.number().int().default(3310),
    /** Virüs imzaları bundan eskiyse tarama yapılmaz, dosya karantinada bekler. */
    CLAMAV_MAX_SIGNATURE_AGE_HOURS: z.coerce.number().int().min(1).default(48),
  })
  .refine((env) => env.NODE_ENV !== 'production' || env.APP_URL.startsWith('https://'), {
    path: ['APP_URL'],
    message: 'Üretimde APP_URL https:// ile başlamalı',
  })
  .refine((env) => env.NODE_ENV !== 'production' || env.GITHUB_API_URL.startsWith('https://'), {
    path: ['GITHUB_API_URL'],
    message: 'Üretimde GITHUB_API_URL https:// ile başlamalı',
  });

export type Env = z.infer<typeof envSchema>;
export const ENV = Symbol('ENV');

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  // .env dosyasındaki boş satırlar ("SMTP_USER=") verilmemiş sayılır.
  const filled = Object.fromEntries(Object.entries(source).filter(([, value]) => value !== ''));
  const result = envSchema.safeParse(filled);
  if (!result.success) {
    // Değerler değil yalnızca alan adları yazılır: gizli bilgi loga düşmez.
    const problems = result.error.issues.map((issue) => `  ${issue.path.join('.')}: ${issue.message}`);
    throw new Error(`Ortam ayarları geçersiz:\n${problems.join('\n')}`);
  }
  return result.data;
}
