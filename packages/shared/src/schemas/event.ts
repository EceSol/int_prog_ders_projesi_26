import { z } from 'zod';
import { ASSIGNABLE_EVENT_ROLES } from '../roles.js';
import { fullNameSchema } from './account.js';
import {
  blankToNull,
  blankToUndefined,
  emailSchema,
  hexColorSchema,
  idSchema,
  reasonSchema,
  toList,
  wholeNumber,
} from './common.js';

export const slugSchema = z
  .string()
  .min(3, 'Kısa ad en az 3 karakter olmalı')
  .max(80)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Yalnızca küçük harf, rakam ve tire kullan');

export const eventNameSchema = z.string().trim().min(3, 'Etkinlik adı en az 3 karakter olmalı').max(160);
export const eventYearSchema = wholeNumber(2020, 2100);
export const contactEmailSchema = z.preprocess(blankToNull, emailSchema.nullable());

export const createEventSchema = z.object({
  name: eventNameSchema,
  slug: slugSchema,
  year: eventYearSchema,
  description: z.string().trim().max(5000).default(''),
  location: z.string().trim().max(200).default(''),
  contactEmail: contactEmailSchema.default(null),
  /** Ayarları, kontenjanları, temayı, SSS'leri ve sponsorları kopyalanacak etkinlik. Tarihler kopyalanmaz. */
  copyFromEventId: z.preprocess(blankToUndefined, idSchema.optional()),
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

export const THEME_FONT_LABELS: Record<(typeof THEME_FONTS)[number], string> = {
  system: 'Sistem yazı tipi',
  'space-grotesk': 'Space Grotesk',
  atkinson: 'Atkinson Hyperlegible',
  pixelify: 'Pixelify Sans',
};
export const THEME_LAYOUT_LABELS: Record<(typeof THEME_LAYOUTS)[number], string> = {
  classic: 'Klasik',
  poster: 'Afiş',
  compact: 'Sıkı',
};
export const HOME_SECTION_LABELS: Record<(typeof HOME_SECTIONS)[number], string> = {
  countdown: 'Geri sayım',
  about: 'Hakkında',
  schedule: 'Takvim',
  people: 'Ekip',
  sponsors: 'Sponsorlar',
  faq: 'Sık sorulan sorular',
};

/** Etkinliğin görsel teması. Her kayıt yeni ve değişmez bir sürümdür. */
export const themeTokensSchema = z.object({
  primary: hexColorSchema,
  accent: hexColorSchema,
  background: hexColorSchema,
  font: z.enum(THEME_FONTS),
  layout: z.enum(THEME_LAYOUTS),
  /** Ana sayfada görünen bölümler, görünme sırasıyla. Formda virgülle ayrılmış metin gelir. */
  sections: z.preprocess(
    toList,
    z
      .array(z.enum(HOME_SECTIONS))
      .max(HOME_SECTIONS.length)
      .refine((sections) => new Set(sections).size === sections.length, 'Aynı bölüm iki kez seçilemez'),
  ),
});
export type ThemeTokens = z.infer<typeof themeTokensSchema>;

/** Yeni etkinliğin ilk teması; panelden yeni sürüm olarak değiştirilir. */
export const DEFAULT_THEME_TOKENS: ThemeTokens = {
  primary: '#2DB6BC',
  accent: '#F28F25',
  background: '#302768',
  font: 'system',
  layout: 'classic',
  sections: ['countdown', 'about', 'schedule', 'people', 'sponsors', 'faq'],
};
