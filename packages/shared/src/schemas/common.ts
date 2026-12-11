import { z } from 'zod';

export const idSchema = z.uuid('Geçersiz kimlik');

/** Sayfalama: sunucu tarafında uygulanır, üst sınır istemciden büyütülemez. */
export const pageQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
export type PageQuery = z.infer<typeof pageQuerySchema>;

export interface Page<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
}

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email('Geçerli bir e-posta adresi gir'))
  .pipe(z.string().max(254));

/** Dışarı açılan bağlantılar yalnızca https olabilir (javascript: ve data: şemaları elenir). */
export const httpsUrlSchema = z
  .url({ protocol: /^https$/, error: 'https:// ile başlayan bir bağlantı gir' })
  .max(500);

export const hexColorSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Renk #RRGGBB biçiminde olmalı');

/** Gerekçe isteyen işlemler (elle seçim, iptal, düzeltme) için ortak alan. */
export const reasonSchema = z.string().trim().min(5, 'Gerekçe en az 5 karakter olmalı').max(500);

/**
 * İki metnin "aynı" sayılıp sayılmadığını karşılaştırmak için anahtar. ASCII büyük harfler önce ayrıca küçültülür:
 * Türkçe küçültme "I" harfini "ı" yapar, bu yüzden "GIT" ile "Git" ayrı sayılırdı. Görünen metin değişmez.
 */
export const sameTextKey = (value: string) =>
  value.replace(/[A-Z]/g, (letter) => letter.toLowerCase()).toLocaleLowerCase('tr');

/** Formdan gelen boş metin "değer yok" demektir: isteğe bağlı alanlarda null'a çevrilir. */
export const blankToNull = (value: unknown) =>
  typeof value === 'string' && value.trim() === '' ? null : value;

export const blankToUndefined = (value: unknown) =>
  typeof value === 'string' && value.trim() === '' ? undefined : value;

/** Liste alanı: formda virgül, boşluk ya da satır sonuyla ayrılmış metin gelir, API'de dizi. */
export const toList = (value: unknown) =>
  typeof value === 'string' ? value.split(/[\s,;]+/).filter(Boolean) : value;

/**
 * Tam sayı alanı. Formdan metin gelir: boş bırakılan alan 0 sayılmaz, hata verir.
 * JSON'daki sayı olduğu gibi geçer.
 */
export const wholeNumber = (min: number, max: number) =>
  z.preprocess(
    (value) => (typeof value === 'string' ? (value.trim() === '' ? null : Number(value.trim())) : value),
    z
      .number({ error: 'Bir sayı gir' })
      .int('Tam sayı gir')
      .min(min, `En az ${min} olabilir`)
      .max(max, `En fazla ${max} olabilir`),
  );

/** Evet/hayır alanı. Formdaki onay kutusu "true" ya da "false" metni gönderir. */
export const yesNo = z.preprocess(
  (value) => (value === 'true' ? true : value === 'false' ? false : value),
  z.boolean({ error: 'Evet ya da hayır seç' }),
);
