import { z } from 'zod';
import { AWARD_KINDS } from '../statuses.js';
import { hasNoNul, idSchema, NUL_MESSAGE, reasonSchema } from './common.js';
import { dateTimeSchema } from './event-time.js';
import { evaluationDraftSchema } from './selection.js';

/**
 * Jüri değerlendirmesi, ödül kategorileri ve halk oylaması.
 * Jüri ölçüt kümesi, aday seçimiyle aynı şemaları kullanır (selection.ts): fark yalnızca kümenin türüdür.
 */

export const JURY_FEEDBACK_MAX = 4000;
/** Bir kategoride en fazla kaç sıra için ödül verilebilir. */
export const MAX_AWARD_PLACES = 10;

export const AWARD_KIND_LABELS: Record<(typeof AWARD_KINDS)[number], string> = {
  jury: 'Jüri ödülü',
  public: 'Halkın favorisi',
};

export const JURY_EVALUATION_LABELS = { draft: 'Taslak', submitted: 'Gönderildi' } as const;

/** Jüri üyesini bir oyuna atar. Değerlendirme, oyunun o anki kesin sürümüne bağlanır. */
export const juryAssignSchema = z.object({ gameId: idSchema, jurorId: idSchema });
export type JuryAssignInput = z.infer<typeof juryAssignSchema>;

/**
 * Puan taslağı ve gönderimi: anahtar ölçüt kimliği, değer puan (aralık kontrolü ölçütün kendi sınırlarına göre
 * serviste yapılır). Geri bildirim metnini yalnızca yazan jüri üyesi görür.
 */
export const juryEvaluationSchema = z.object({
  scores: evaluationDraftSchema.shape.scores,
  feedback: z
    .string()
    .trim()
    .max(JURY_FEEDBACK_MAX, `Geri bildirim en fazla ${JURY_FEEDBACK_MAX} karakter olabilir`)
    .refine(hasNoNul, NUL_MESSAGE)
    .default(''),
});
export type JuryEvaluationInput = z.infer<typeof juryEvaluationSchema>;

/** Gönderilmiş değerlendirmeyi yeniden açmak yalnızca gerekçeyle yapılır. */
export const juryReopenSchema = z.object({ reason: reasonSchema });
export type JuryReopenInput = z.infer<typeof juryReopenSchema>;

const categoryName = z
  .string()
  .normalize('NFC')
  .trim()
  .min(2, 'Kategori adı en az 2 karakter olmalı')
  .max(80, 'Kategori adı çok uzun')
  .refine(hasNoNul, NUL_MESSAGE);
const categoryDescription = z.string().trim().max(500, 'Açıklama çok uzun').refine(hasNoNul, NUL_MESSAGE);
const categoryPosition = z.number('Sırayı sayı olarak gir').int('Sıra tam sayı olmalı').min(0).max(1000);

export const awardCategoryCreateSchema = z.object({
  name: categoryName,
  description: categoryDescription.default(''),
  kind: z.enum(AWARD_KINDS).default('jury'),
  position: categoryPosition.default(0),
});
export type AwardCategoryCreateInput = z.infer<typeof awardCategoryCreateSchema>;

/** Kategorinin türü sonradan değişmez: kazananlar ve oylar türüne göre anlam taşır. */
export const awardCategoryUpdateSchema = z
  .object({ name: categoryName, description: categoryDescription, position: categoryPosition })
  .partial()
  .refine((value) => Object.keys(value).length > 0, 'En az bir alan gönder');
export type AwardCategoryUpdateInput = z.infer<typeof awardCategoryUpdateSchema>;

/**
 * Bir kategorinin kazananları, sırasıyla (ilk eleman 1. olur). Boş liste kazananları temizler.
 * Sıralamadan sapma ya da eksik değerlendirme varsa gerekçe zorunludur; bunu serviste kontrol ederiz
 * çünkü karar hesaplanan sıralamaya bağlıdır.
 */
export const determineAwardsSchema = z.object({
  winners: z
    .array(
      z.object({
        gameId: idSchema,
        note: z.string().trim().max(500, 'Not çok uzun').refine(hasNoNul, NUL_MESSAGE).default(''),
      }),
    )
    .max(MAX_AWARD_PLACES, `En fazla ${MAX_AWARD_PLACES} sıra için ödül verilebilir`)
    .superRefine((winners, context) => {
      const seen = new Set<string>();
      winners.forEach((winner, index) => {
        const id = winner.gameId.toLowerCase();
        if (seen.has(id)) {
          context.addIssue({
            code: 'custom',
            path: [index, 'gameId'],
            message: 'Aynı oyun bir kategoride iki kez kazanamaz',
          });
        }
        seen.add(id);
      });
    }),
  reason: reasonSchema.optional(),
});
export type DetermineAwardsInput = z.infer<typeof determineAwardsSchema>;

/**
 * Sonuçların açıklanması: hemen, planlanan bir zamanda ya da planı iptal et.
 * Açıklanma zamanı etkinlik ayarlarındaki "jüri sonuç zamanı"dır; sayfalar bu zamanı her okumada veritabanı
 * saatiyle karşılaştırır, bu yüzden zamanı gelen sonuç için ayrıca bir iş çalışmaz.
 */
export const announceAwardsSchema = z
  .object({ mode: z.enum(['now', 'schedule', 'cancel']), at: dateTimeSchema.optional() })
  .refine((value) => value.mode !== 'schedule' || value.at !== undefined, {
    path: ['at'],
    message: 'Planlanan zamanı seç',
  });
export type AnnounceAwardsInput = z.infer<typeof announceAwardsSchema>;

/** Halk oyu: kategori adresten gelir, gövdede yalnızca oyun. */
export const castVoteSchema = z.object({ gameId: idSchema });
export type CastVoteInput = z.infer<typeof castVoteSchema>;
