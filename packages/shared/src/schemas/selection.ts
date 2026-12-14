import { z } from 'zod';
import { ASSIGNMENT_STATUSES, SELECTION_OUTCOMES } from '../statuses.js';
import { hasNoNul, idSchema, NUL_MESSAGE, reasonSchema } from './common.js';

/** Aday seçimi: ölçütler, değerlendirici atama, puanlama ve asil/yedek listesi. */

export const CRITERIA_MAX = 20;
export const NOTE_MAX = 2000;

export const OUTCOME_LABELS: Record<(typeof SELECTION_OUTCOMES)[number], string> = {
  selected: 'Asil',
  waitlisted: 'Yedek',
  rejected: 'Ret',
};

export const ASSIGNMENT_STATUS_LABELS: Record<(typeof ASSIGNMENT_STATUSES)[number], string> = {
  pending: 'Bekliyor',
  submitted: 'Gönderildi',
  recused: 'Çekildi',
};

export const criterionInputSchema = z
  .object({
    // NFC: "İ" tek karakter da, "I" + birleşik nokta da olabilir; ikisi aynı ad sayılsın diye tek biçime çevrilir.
    name: z
      .string()
      .normalize('NFC')
      .trim()
      .min(2, 'Ölçüt adı en az 2 karakter olmalı')
      .max(80, 'Ölçüt adı çok uzun')
      .refine(hasNoNul, NUL_MESSAGE),
    description: z.string().trim().max(500, 'Açıklama çok uzun').refine(hasNoNul, NUL_MESSAGE).default(''),
    minScore: z.number().int('Tam sayı gir').min(0, 'En düşük puan 0’dan küçük olamaz').max(99),
    maxScore: z.number().int('Tam sayı gir').min(1, 'En yüksek puan en az 1 olmalı').max(100),
    weight: z
      .number('Ağırlığı sayı olarak gir')
      .int('Ağırlık tam sayı olmalı')
      .min(1, 'Ağırlık en az 1 olmalı')
      .max(100, 'Ağırlık en fazla 100 olabilir'),
  })
  .refine((criterion) => criterion.minScore < criterion.maxScore, {
    path: ['maxScore'],
    message: 'En yüksek puan, en düşükten büyük olmalı',
  });
export type CriterionInput = z.infer<typeof criterionInputSchema>;

/** Kümenin bütün ölçütleri tek seferde gönderilir; dizideki sıra ekrandaki sıradır. */
export const replaceCriteriaSchema = z
  .object({ criteria: z.array(criterionInputSchema).min(1, 'En az bir ölçüt gerekli').max(CRITERIA_MAX) })
  .superRefine((value, context) => {
    const seen = new Set<string>();
    value.criteria.forEach((criterion, index) => {
      const key = criterion.name.toLocaleLowerCase('tr').normalize('NFC');
      if (seen.has(key)) {
        context.addIssue({
          code: 'custom',
          path: ['criteria', index, 'name'],
          message: 'Aynı ada sahip iki ölçüt olamaz',
        });
      }
      seen.add(key);
    });
  });
export type ReplaceCriteriaInput = z.infer<typeof replaceCriteriaSchema>;

export const createCriteriaSetSchema = z.object({ copyFromActive: z.boolean().default(true) });
export type CreateCriteriaSetInput = z.infer<typeof createCriteriaSetSchema>;

/**
 * Etkinleştirme, kişinin ekranda gördüğü taslak sürümü için istenir: `revision` ölçüt listesinin özetidir.
 * Taslak arada başka biri tarafından değiştirildiyse API etkinleştirmeyi reddeder.
 */
export const activateCriteriaSetSchema = z.object({
  revision: z.string().min(1, 'Sürüm bilgisi eksik').max(100),
});
export type ActivateCriteriaSetInput = z.infer<typeof activateCriteriaSetSchema>;

export const manualAssignSchema = z.object({ applicationId: idSchema, evaluatorId: idSchema });
export type ManualAssignInput = z.infer<typeof manualAssignSchema>;

/**
 * Puan taslağı: anahtar ölçüt kimliği, değer puan. Aralık kontrolü ölçütün kendi sınırlarına göre serviste yapılır.
 * UUID büyük harfle de yazılabilir; veritabanı küçük harfle tuttuğu için anahtarlar küçültülür, küçültünce
 * aynı kimliğe düşen iki anahtar (aynı ölçüte iki puan) reddedilir.
 */
export const evaluationDraftSchema = z.object({
  scores: z
    .record(idSchema, z.number('Puanı sayı olarak gir').int('Puan tam sayı olmalı').min(0).max(100))
    .transform((scores, context) => {
      const lowered: Record<string, number> = {};
      for (const [key, value] of Object.entries(scores)) {
        const id = key.toLowerCase();
        if (Object.hasOwn(lowered, id)) {
          context.addIssue({ code: 'custom', path: [key], message: 'Aynı ölçüt için iki puan var' });
          return z.NEVER;
        }
        lowered[id] = value;
      }
      return lowered;
    }),
  privateNote: z
    .string()
    .trim()
    .max(NOTE_MAX, `Not en fazla ${NOTE_MAX} karakter olabilir`)
    .refine(hasNoNul, NUL_MESSAGE)
    .default(''),
});
export type EvaluationDraftInput = z.infer<typeof evaluationDraftSchema>;

export const recuseSchema = z.object({ reason: reasonSchema });
export type RecuseInput = z.infer<typeof recuseSchema>;

export const assignmentQuerySchema = z.object({ status: z.enum(ASSIGNMENT_STATUSES).optional() });
export type AssignmentQuery = z.infer<typeof assignmentQuerySchema>;

/**
 * Liste oluşturma. Kesinleşmiş liste varsa bu bir düzeltme sürümüdür ve gerekçe zorunludur;
 * bunu serviste kontrol ederiz çünkü karar veritabanındaki duruma bağlıdır.
 *
 * `expectedDraft`: ekranda görülen açık taslak (kimliği ve içerik sürümü); `null` "taslak yok" demektir.
 * Verilirse, yeni liste yalnızca gerçekten o taslağın yerine geçecekse hazırlanır; arada başkası taslak açtıysa
 * ya da taslağı elle değiştirdiyse işlem reddedilir. Alan hiç gönderilmezse bu denetim yapılmaz.
 */
export const createSelectionListSchema = z.object({
  reason: reasonSchema.optional(),
  expectedDraft: z
    .object({ id: idSchema, revision: z.string().min(1, 'Taslak sürümü gerekli').max(100) })
    .nullable()
    .optional(),
});
export type CreateSelectionListInput = z.infer<typeof createSelectionListSchema>;

export const moveEntrySchema = z.object({ outcome: z.enum(SELECTION_OUTCOMES), reason: reasonSchema });
export type MoveEntryInput = z.infer<typeof moveEntrySchema>;

export const finalizeListSchema = z
  .object({ force: z.boolean().default(false), reason: reasonSchema.optional() })
  .refine((value) => !value.force || value.reason !== undefined, {
    path: ['reason'],
    message: 'Eksik değerlendirmeyle kesinleştirmek için gerekçe yaz',
  });
export type FinalizeListInput = z.infer<typeof finalizeListSchema>;
