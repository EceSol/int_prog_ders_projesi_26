import { z } from 'zod';
import { ATTENDANCE_STATUSES } from '../statuses.js';
import { idSchema, reasonSchema } from './common.js';
import { blankToUndefined } from './training.js';
import { trainingDateTimeSchema } from './training-time.js';

export const attendanceSessionInputSchema = z
  .object({
    title: z.string().trim().min(2, 'Oturum adı en az 2 karakter olmalı').max(160),
    startsAt: trainingDateTimeSchema,
    endsAt: trainingDateTimeSchema,
    lateAfterMinutes: z.coerce
      .number('Dakikayı sayı olarak gir')
      .int('Tam dakika gir')
      .min(0, 'Eksi olamaz')
      .max(180, 'En çok 180 dakika')
      .default(10),
    qrRotationSeconds: z.coerce
      .number('Saniyeyi sayı olarak gir')
      .int('Tam saniye gir')
      .min(10, 'En az 10 saniye')
      .max(120, 'En çok 120 saniye')
      .default(30),
  })
  .refine((value) => value.endsAt > value.startsAt, {
    path: ['endsAt'],
    message: 'Bitiş, başlangıçtan sonra olmalı',
  });
export type AttendanceSessionInput = z.infer<typeof attendanceSessionInputSchema>;

/** QR'ı kaç dakika açık tutacağı. */
export const openQrSchema = z.object({
  minutes: z.coerce
    .number('Dakikayı sayı olarak gir')
    .int('Tam dakika gir')
    .min(1, 'En az 1 dakika')
    .max(240, 'En çok 240 dakika')
    .default(15),
});
export type OpenQrInput = z.infer<typeof openQrSchema>;

/** Katılımcının okuttuğu QR'daki jeton. */
export const scanAttendanceSchema = z.object({ token: z.string().trim().min(20).max(400) });
export type ScanAttendanceInput = z.infer<typeof scanAttendanceSchema>;

/** Elle yoklama. Var olan kaydı değiştirirken gerekçe zorunludur; ilk kayıtta isteğe bağlıdır. */
export const manualAttendanceSchema = z.object({
  participantId: idSchema,
  status: z.enum(ATTENDANCE_STATUSES),
  reason: z.preprocess(blankToUndefined, reasonSchema.optional()),
});
export type ManualAttendanceInput = z.infer<typeof manualAttendanceSchema>;
