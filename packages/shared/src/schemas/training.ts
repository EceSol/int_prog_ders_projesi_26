import { z } from 'zod';
import { MATERIAL_KINDS, TRAINING_STAFF_ROLES } from '../statuses.js';
import { httpsUrlSchema, idSchema, reasonSchema } from './common.js';
import { trainingDateTimeSchema } from './training-time.js';

/** Formdaki boş kutu "verilmedi" demektir. */
export const blankToUndefined = (value: unknown) =>
  typeof value === 'string' && value.trim() === '' ? undefined : value;

export const trainingInputSchema = z
  .object({
    title: z.string().trim().min(3, 'Başlık en az 3 karakter olmalı').max(160),
    description: z.string().trim().max(5000).default(''),
    location: z.string().trim().max(200).default(''),
    startsAt: trainingDateTimeSchema,
    endsAt: trainingDateTimeSchema,
  })
  .refine((value) => value.endsAt > value.startsAt, {
    path: ['endsAt'],
    message: 'Bitiş, başlangıçtan sonra olmalı',
  })
  .refine((value) => value.endsAt.getTime() - value.startsAt.getTime() <= 24 * 3_600_000, {
    path: ['endsAt'],
    message: 'Bir eğitim en fazla 24 saat sürebilir',
  });
export type TrainingInput = z.infer<typeof trainingInputSchema>;

export const cancelTrainingSchema = z.object({ reason: reasonSchema });
export type CancelTrainingInput = z.infer<typeof cancelTrainingSchema>;

export const assignStaffSchema = z.object({
  userId: idSchema,
  role: z.enum(TRAINING_STAFF_ROLES),
});
export type AssignStaffInput = z.infer<typeof assignStaffSchema>;

const materialTitle = z.string().trim().min(2, 'Başlık en az 2 karakter olmalı').max(160);

/** Dosyasız materyal: ya metin (body) ya da bağlantı (url). Dosya ayrı uçtan yüklenir. */
export const materialInputSchema = z
  .object({
    kind: z.enum(MATERIAL_KINDS),
    title: materialTitle,
    body: z.preprocess(blankToUndefined, z.string().trim().max(10_000).optional()),
    url: z.preprocess(blankToUndefined, httpsUrlSchema.optional()),
  })
  .refine((value) => (value.body === undefined) !== (value.url === undefined), {
    path: ['body'],
    message: 'Metin ya da bağlantıdan birini yaz; ikisini birden verme',
  });
export type MaterialInput = z.infer<typeof materialInputSchema>;

/** Dosya yüklemede alanlar adresin sorgusunda gelir (gövdede yalnızca dosya olabilir). */
export const materialUploadQuerySchema = z.object({
  kind: z.enum(MATERIAL_KINDS),
  title: materialTitle,
});
export type MaterialUploadQuery = z.infer<typeof materialUploadQuerySchema>;

export const questionInputSchema = z.object({
  body: z.string().trim().min(5, 'Soru en az 5 karakter olmalı').max(1000),
});
export type QuestionInput = z.infer<typeof questionInputSchema>;

export const answerInputSchema = z.object({
  answer: z.string().trim().min(2, 'Cevap en az 2 karakter olmalı').max(2000),
});
export type AnswerInput = z.infer<typeof answerInputSchema>;

export const feedbackInputSchema = z.object({
  rating: z.coerce
    .number('Puan seç')
    .int('1 ile 5 arasında bir puan seç')
    .min(1, 'Puan seç')
    .max(5, 'En çok 5'),
  comment: z.string().trim().max(1000).default(''),
});
export type FeedbackInput = z.infer<typeof feedbackInputSchema>;
