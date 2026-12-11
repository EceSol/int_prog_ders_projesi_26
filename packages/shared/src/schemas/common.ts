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
