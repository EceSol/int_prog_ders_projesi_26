import { z } from 'zod';
import {
  blankToNull,
  blankToUndefined,
  emailSchema,
  pageQuerySchema,
  phoneSchema,
  reasonSchema,
} from './common.js';

export const PASSWORD_MIN = 12;
export const PASSWORD_MAX = 128;

export const passwordSchema = z
  .string()
  .min(PASSWORD_MIN, `Parola en az ${PASSWORD_MIN} karakter olmalı`)
  .max(PASSWORD_MAX, `Parola en fazla ${PASSWORD_MAX} karakter olabilir`);

export const signInSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Parolanı gir').max(PASSWORD_MAX),
});
export type SignInInput = z.infer<typeof signInSchema>;

export const fullNameSchema = z.string().trim().min(3, 'Ad soyad en az 3 karakter olmalı').max(120);

export const updateProfileSchema = z.object({
  name: fullNameSchema,
  bio: z.preprocess(blankToNull, z.string().trim().max(500).nullable()),
  phone: z.preprocess(blankToNull, phoneSchema.nullable().optional()),
});
export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;

export const createUserSchema = z.object({ email: emailSchema, name: fullNameSchema });
export type CreateUserInput = z.infer<typeof createUserSchema>;

export const listUsersQuerySchema = pageQuerySchema.extend({
  search: z.preprocess(blankToUndefined, z.string().trim().min(2).max(100).optional()),
});

export const setUserActiveSchema = z.object({ active: z.boolean(), reason: reasonSchema });
export type SetUserActiveInput = z.infer<typeof setUserActiveSchema>;

export const requestPasswordResetSchema = z.object({ email: emailSchema });
export type RequestPasswordResetInput = z.infer<typeof requestPasswordResetSchema>;

/** Aktivasyon ve parola yenileme: jeton e-postadaki bağlantıdan, parola kullanıcıdan gelir. */
export const setPasswordWithTokenSchema = z.object({
  token: z.string().min(20).max(200),
  password: passwordSchema,
});
export type SetPasswordWithTokenInput = z.infer<typeof setPasswordWithTokenSchema>;
