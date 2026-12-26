import { z } from 'zod';
import {
  blankToNull,
  blankToUndefined,
  hasNoNul,
  httpsUrlSchema,
  idSchema,
  NUL_MESSAGE,
  reasonSchema,
} from './common.js';
import { dateTimeSchema } from './event-time.js';

/** Bir oyuna en fazla kaç ekran görüntüsü eklenir. */
export const MAX_GAME_SCREENSHOTS = 8;
/** Bir oyunun en fazla kaç teslim sürümü olur (her sürüm depoda yer tutar). */
export const MAX_GAME_VERSIONS = 30;

/**
 * Jam takvimi. Başlangıçtan önce teslim açılmaz; son tarihten sonra takım değişiklik yapamaz.
 * Tema ve yaratıcı girdi açıklanma zamanı bu forma ait değildir.
 */
export const updateJamScheduleSchema = z
  .object({
    startsAt: dateTimeSchema,
    submissionDeadline: dateTimeSchema,
    /** Yarışma kuralları. Gönderilmezse eskisi kalır. */
    rules: z.string().trim().max(20_000).optional(),
    /** Yürürlükteki bir son tarihi değiştirirken zorunlu; ilk kurulumda gerekmez (serviste denetlenir). */
    reason: z.preprocess(blankToUndefined, reasonSchema.optional()),
  })
  .refine((value) => value.startsAt < value.submissionDeadline, {
    path: ['submissionDeadline'],
    message: 'Teslim son tarihi başlangıçtan sonra olmalı',
  });
export type UpdateJamScheduleInput = z.infer<typeof updateJamScheduleSchema>;

export const updateJamThemeSchema = z.object({
  themeTitle: z.string().trim().min(1, 'Tema başlığını yaz').max(100).refine(hasNoNul, NUL_MESSAGE),
  themeDescription: z.string().trim().max(4000).refine(hasNoNul, NUL_MESSAGE),
  revealAt: dateTimeSchema,
});
export type UpdateJamThemeInput = z.infer<typeof updateJamThemeSchema>;

/** Süre uzatma: takım boş bırakılırsa bütün takımlara uygulanır. */
export const createDeadlineExtensionSchema = z.object({
  teamId: z.preprocess(blankToNull, idSchema.nullable()),
  newDeadline: dateTimeSchema,
  reason: reasonSchema,
});
export type CreateDeadlineExtensionInput = z.infer<typeof createDeadlineExtensionSchema>;

const optionalHttps = z.preprocess(blankToNull, httpsUrlSchema.nullable());

/** Formdaki "Unity, C#; Aseprite" gibi metin listeye çevrilir. Virgül, noktalı virgül ve satır sonu ayırır. */
const technologyList = z.preprocess(
  (value) =>
    typeof value === 'string'
      ? value
          .split(/[,;\n]+/)
          .map((item) => item.trim())
          .filter(Boolean)
      : value,
  z.array(z.string().trim().min(1).max(40)).max(20, 'En fazla 20 teknoloji yaz'),
);

/** Oyun kaydı. Kapak, ekran görüntüleri ve sürümler ayrı uçlardan gelir; üyeler ve görevleri takımdan okunur. */
export const saveGameSchema = z.object({
  title: z.string().trim().min(2, 'Oyunun adı en az 2 karakter olmalı').max(100),
  description: z.string().trim().max(4000).default(''),
  genre: z.string().trim().max(60).default(''),
  engine: z.string().trim().max(60).default(''),
  technologies: technologyList.default([]),
  videoUrl: optionalHttps.default(null),
  sourceUrl: optionalHttps.default(null),
  instructions: z.string().trim().max(4000).default(''),
});
export type SaveGameInput = z.infer<typeof saveGameSchema>;

/** İndirme bağlantısıyla teslim: oyun başka bir yerde (itch.io, Drive...) duruyor. */
export const submitLinkVersionSchema = z.object({
  downloadUrl: httpsUrlSchema,
  notes: z.string().trim().max(1000).default(''),
});
export type SubmitLinkVersionInput = z.infer<typeof submitLinkVersionSchema>;

/** Organizatör yayına alınacak sürümü seçer. */
export const publishGameSchema = z.object({ versionId: idSchema });
export type PublishGameInput = z.infer<typeof publishGameSchema>;
