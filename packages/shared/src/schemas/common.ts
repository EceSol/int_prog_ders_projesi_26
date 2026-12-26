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

/** PostgreSQL metin sütunu NUL (\u0000) karakterini kabul etmez; kaydedilmeye kalkılırsa kişi genel bir 500 görür. */
export const hasNoNul = (value: string) => !value.includes('\u0000');
export const NUL_MESSAGE = 'Metin geçersiz bir karakter içeriyor';

/** Gerekçe isteyen işlemler (elle seçim, iptal, düzeltme) için ortak alan. */
export const reasonSchema = z
  .string()
  .trim()
  .min(5, 'Gerekçe en az 5 karakter olmalı')
  .max(500)
  .refine(hasNoNul, NUL_MESSAGE);

/**
 * Karşılaştırma için harfler: Unicode birleştirilir (I + nokta = İ), metin bütün olarak Türkçe küçültülür (bağlama
 * duyarlı harfler doğru küçülsün diye), sonra aslı büyük "I" olan yerler belirsiz "I" olarak işaretlenir.
 */
const comparableLetters = (value: string) => {
  const original = [...value.normalize('NFC')];
  const lowered = [...original.join('').toLocaleLowerCase('tr')];
  if (lowered.length !== original.length) return lowered;
  return lowered.map((letter, index) => (original[index] === 'I' ? 'I' : letter));
};

const sameLetter = (a: string, b: string) =>
  a === b || (a === 'I' && (b === 'ı' || b === 'i')) || (b === 'I' && (a === 'ı' || a === 'i'));

const sameLetters = (left: string[], right: string[]) =>
  left.length === right.length && left.every((letter, index) => sameLetter(letter, right[index]!));

/**
 * İki metin "aynı" mı (büyük/küçük harf farkı sayılmaz). Büyük "I" Türkçede "ı", İngilizcede "i" olabilir: bu yüzden
 * her "I" ikisiyle de eşleşir ("HAYIR" = "Hayır", "GIT" = "Git", "Işık IDE" = "ışık ide"); açıkça yazılmış "ı" ile
 * "i" ise ayrı kalır ("Kır" ≠ "Kir"). Görünen metin değişmez.
 */
export const sameText = (a: string, b: string) => sameLetters(comparableLetters(a), comparableLetters(b));

/**
 * Listede aynı metin ilk görüldüğü yazımla bir kez kalır. Her öğe yalnızca listede KALAN öğelerle karşılaştırılır
 * (atılan bir yazım başka bir değeri düşürmesin) ve harfleri bir kez hesaplanır.
 */
export const uniqueText = (items: string[]) => {
  const kept: { item: string; letters: string[] }[] = [];
  for (const item of items) {
    const letters = comparableLetters(item);
    if (!kept.some((entry) => sameLetters(entry.letters, letters))) kept.push({ item, letters });
  }
  return kept.map((entry) => entry.item);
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

/** Telefon: boşluk, tire ve parantez atılır; baştaki + korunur. */
export const normalizePhone = (value: string) => value.replace(/[\s().-]/g, '');

export const phoneSchema = z
  .string()
  .transform(normalizePhone)
  .pipe(z.string().regex(/^\+?[0-9]{10,15}$/, 'Telefonunu alan koduyla yaz (örn. 0555 123 45 67)'));
