import { z } from 'zod';
import { ASSIGNABLE_EVENT_ROLES } from '../roles.js';
import { fullNameSchema } from './account.js';
import { emailSchema, hexColorSchema, reasonSchema } from './common.js';

export const slugSchema = z
  .string()
  .min(3)
  .max(80)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Yalnızca küçük harf, rakam ve tire kullan');

export const createEventSchema = z.object({
  name: z.string().trim().min(3, 'Etkinlik adı en az 3 karakter olmalı').max(160),
  slug: slugSchema,
  year: z.number().int().min(2020).max(2100),
  description: z.string().trim().max(5000).default(''),
  location: z.string().trim().max(200).default(''),
  contactEmail: emailSchema.nullable().default(null),
});
export type CreateEventInput = z.infer<typeof createEventSchema>;

/** Ekip daveti: kişi e-postayla eklenir. Hesabı yoksa açılır ve aktivasyon bağlantısı gider. */
export const inviteStaffSchema = z.object({
  email: emailSchema,
  name: fullNameSchema,
  role: z.enum(ASSIGNABLE_EVENT_ROLES),
});
export type InviteStaffInput = z.infer<typeof inviteStaffSchema>;

export const revokeRoleSchema = z.object({ reason: reasonSchema });
export type RevokeRoleInput = z.infer<typeof revokeRoleSchema>;

/** Yazı tipi dosyası yüklenmez, bu listeden seçilir (güvenlik ve lisans). */
export const THEME_FONTS = ['system', 'space-grotesk', 'atkinson', 'pixelify'] as const;
export const THEME_LAYOUTS = ['classic', 'poster', 'compact'] as const;
export const HOME_SECTIONS = ['countdown', 'about', 'schedule', 'people', 'sponsors', 'faq'] as const;

/** Etkinliğin görsel teması. Her kayıt yeni ve değişmez bir sürümdür. */
export const themeTokensSchema = z.object({
  primary: hexColorSchema,
  accent: hexColorSchema,
  background: hexColorSchema,
  font: z.enum(THEME_FONTS),
  layout: z.enum(THEME_LAYOUTS),
  sections: z.array(z.enum(HOME_SECTIONS)).max(HOME_SECTIONS.length),
});
export type ThemeTokens = z.infer<typeof themeTokensSchema>;
