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
 * İki metnin "aynı" sayılıp sayılmadığı için anahtarlar. Tek anahtar yetmez: Türkçe küçültme "HAYIR" ile "Hayır"ı
 * eşler ama "I"yı "ı" yaptığından "GIT" ile "Git"i ayırır; ASCII küçültme tersini yapar. İki metin anahtarlardan
 * herhangi birinde eşleşirse aynı sayılır; "Kır" ile "Kir" ikisinde de ayrı kalır. Görünen metin değişmez.
 */
export const sameTextKeys = (value: string) => [
  value.toLocaleLowerCase('tr'),
  value.replace(/[A-Z]/g, (letter) => letter.toLowerCase()).toLocaleLowerCase('tr'),
];

/** Listede aynı metin ilk görüldüğü yazımla bir kez kalır. */
export const uniqueText = (items: string[]) => {
  const seen = new Set<string>();
  return items.filter((item) => {
    const keys = sameTextKeys(item);
    if (keys.some((key) => seen.has(key))) return false;
    for (const key of keys) seen.add(key);
    return true;
  });
};

/** Formdan gelen boş metin "değer yok" demektir: isteğe bağlı alanlarda null'a çevrilir. */
export const blankToNull = (value: unknown) =>
  typeof value === 'string' && value.trim() === '' ? null : value;

export const blankToUndefined = (value: unknown) =>
  typeof value === 'string' && value.trim() === '' ? undefined : value;

/** Liste alanı: formda virgül, boşluk ya da satır sonuyla ayrılmış metin gelir, API'de dizi. */
export const toList = (value: unknown) =>
  typeof value === 'string' ? value.split(/[\s,;]+/).filter(Boolean) : value;

const DIGITS_ONLY = /^\d+$/;

/**
 * Tam sayı alanı. Formdan metin gelir: boş bırakılan alan 0 sayılmaz, hata verir.
 * Metin yalnızca rakamlardan oluşmalı (baştaki ve sondaki boşluk kırpılır): "1.000" gibi binlik
 * ayırıcılı yazım Number() ile 1'e dönüp sessizce yanlış kontenjan olmasın diye reddedilir.
 * JSON'daki sayı olduğu gibi geçer.
 */
export const wholeNumber = (min: number, max: number) =>
  z.preprocess(
    (value) => {
      if (typeof value !== 'string') return value;
      const text = value.trim();
      if (text === '') return null;
      return DIGITS_ONLY.test(text) ? Number(text) : Number.NaN;
    },
    z
      .number({
        error: (issue) =>
          Number.isNaN(issue.input)
            ? 'Sayıyı yalnızca rakamlarla yaz (nokta, virgül ya da boşluk olmadan)'
            : 'Bir sayı gir',
      })
      .int('Tam sayı gir')
      .min(min, `En az ${min} olabilir`)
      .max(max, `En fazla ${max} olabilir`),
  );

/** Evet/hayır alanı. Formdaki onay kutusu "true" ya da "false" metni gönderir. */
export const yesNo = z.preprocess(
  (value) => (value === 'true' ? true : value === 'false' ? false : value),
  z.boolean({ error: 'Evet ya da hayır seç' }),
);
