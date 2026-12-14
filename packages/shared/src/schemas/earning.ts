import { z } from 'zod';
import { MAX_EARNING_MINUTES, MAX_HOURLY_RATE_KURUS } from '../earnings.js';
import { TRAINING_STAFF_ROLES } from '../statuses.js';
import { idSchema, reasonSchema } from './common.js';
import { trainingDateTimeSchema } from './training-time.js';

const minutes = z
  .number('Süreyi dakika olarak gir')
  .int('Süre tam dakika olmalı')
  .min(0, 'Süre eksi olamaz')
  .max(MAX_EARNING_MINUTES, 'Süre en fazla 30 gün olabilir');

/**
 * Yeni tarife. Kapsam: role + (isteğe bağlı kişi) + (isteğe bağlı eğitim).
 * Öncelik: kişi+eğitim > kişi > eğitim > rol.
 */
export const rateInputSchema = z.object({
  role: z.enum(TRAINING_STAFF_ROLES),
  userId: idSchema.nullable().default(null),
  trainingId: idSchema.nullable().default(null),
  hourlyRateKurus: z
    .number('Saatlik ücreti gir')
    .int('Ücret kuruş cinsinden tam sayı olmalı')
    .min(0, 'Ücret eksi olamaz')
    .max(MAX_HOURLY_RATE_KURUS, 'Ücret çok yüksek'),
});
export type RateInput = z.infer<typeof rateInputSchema>;

export const actualMinutesSchema = z.object({ actualMinutes: minutes });
export type ActualMinutesInput = z.infer<typeof actualMinutesSchema>;

/** approvedMinutes verilmezse gerçekleşen süre onaylanır. */
export const approveEarningSchema = z.object({ approvedMinutes: minutes.optional() });
export type ApproveEarningInput = z.infer<typeof approveEarningSchema>;

export const adjustEarningSchema = z.object({ newMinutes: minutes, reason: reasonSchema });
export type AdjustEarningInput = z.infer<typeof adjustEarningSchema>;

export const payEarningSchema = z.object({
  paidAt: trainingDateTimeSchema,
  note: z.string().trim().min(3, 'Açıklama en az 3 karakter olmalı').max(500),
});
export type PayEarningInput = z.infer<typeof payEarningSchema>;
