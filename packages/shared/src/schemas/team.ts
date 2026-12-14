import { z } from 'zod';
import { CREATIVE_INPUT_KINDS } from '../statuses.js';
import { blankToNull, blankToUndefined, idSchema, reasonSchema, wholeNumber } from './common.js';

const hasAnyKey = (value: object) => Object.keys(value).length > 0;
const NOTHING_TO_SAVE = 'En az bir alan gönder';

// ---------------------------------------------------------------------------------------------
// Yaratıcı girdi (yönerge §09)
// ---------------------------------------------------------------------------------------------

export type CreativeInputKind = (typeof CREATIVE_INPUT_KINDS)[number];

export const CREATIVE_INPUT_KIND_LABELS: Record<CreativeInputKind, string> = {
  concept: 'Kavram',
  color: 'Renk',
  sentence: 'Cümle',
};

/** Renk girdisi her zaman "#RRGGBB" yazısıdır: 7 karakter. */
export const COLOR_INPUT_LENGTH = 7;

/** Bir etkinlikte tanımlanabilecek en çok girdi türü. */
export const MAX_CREATIVE_INPUT_TYPES = 20;

/** Etkinlik oluşturulurken açılan varsayılan türler: 2 kavram, 2 renk, 1 cümle. */
export const DEFAULT_CREATIVE_INPUT_TYPES: readonly {
  kind: CreativeInputKind;
  label: string;
  count: number;
  maxLength: number;
}[] = [
  { kind: 'concept', label: 'Kavram', count: 2, maxLength: 40 },
  { kind: 'color', label: 'Renk', count: 2, maxLength: COLOR_INPUT_LENGTH },
  { kind: 'sentence', label: 'Cümle', count: 1, maxLength: 200 },
];

/** Türün en çok uzunluğu verilmediyse kullanılan değer. */
export const defaultMaxLength = (kind: CreativeInputKind) =>
  DEFAULT_CREATIVE_INPUT_TYPES.find((type) => type.kind === kind)?.maxLength ?? 40;

const COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;

/** Girilen değeri saklanacak biçime getirir: baştaki ve sondaki boşluk atılır, renk büyük harfe çevrilir. */
export function normalizeCreativeValue(kind: CreativeInputKind, value: string): string {
  const text = value.trim();
  return kind === 'color' ? text.toUpperCase() : text;
}

/**
 * Bir girdinin türüne göre geçerli olup olmadığı. Hata varsa kullanıcıya gösterilecek metin döner.
 * Boş değer hata değildir: boş bırakılan kutu "girilmemiş" demektir. Tarayıcı ve API aynı kuralı kullanır.
 */
export function creativeValueProblem(
  kind: CreativeInputKind,
  rawValue: string,
  maxLength: number,
): string | undefined {
  const value = rawValue.trim();
  if (value === '') return undefined;
  if (kind === 'color') return COLOR_PATTERN.test(value) ? undefined : 'Renk #RRGGBB biçiminde olmalı';
  const length = [...value].length;
  return length > maxLength ? `En fazla ${maxLength} karakter olabilir (${length} yazdın)` : undefined;
}

const typeLabelSchema = z
  .string()
  .trim()
  .min(2, 'Ad en az 2 karakter olmalı')
  .max(60, 'Ad en fazla 60 karakter olabilir');

export const creativeInputTypeSchema = z.object({
  kind: z.enum(CREATIVE_INPUT_KINDS, 'Türü seç'),
  label: typeLabelSchema,
  /** Kişi başına kaç tane istendiği. */
  count: wholeNumber(1, 10),
  /** Verilmezse türe göre varsayılan kullanılır; renkte her zaman 7. */
  maxLength: z.preprocess(blankToUndefined, wholeNumber(1, 500).optional()),
});
export type CreativeInputTypeInput = z.infer<typeof creativeInputTypeSchema>;

/** Tür sonradan değişmez (kavram renge dönmez): yanlışsa silinip yenisi eklenir. */
export const updateCreativeInputTypeSchema = z
  .object({
    label: typeLabelSchema,
    count: wholeNumber(1, 10),
    maxLength: wholeNumber(1, 500),
  })
  .partial()
  .refine(hasAnyKey, NOTHING_TO_SAVE);
export type UpdateCreativeInputTypeInput = z.infer<typeof updateCreativeInputTypeSchema>;

export const MAX_CREATIVE_ENTRIES = 100;

/**
 * Katılımcının kendi girdileri. Yalnızca gönderilen kutular işlenir; boş değer o kutuyu temizler.
 * Değerin türe göre uygunluğu (renk biçimi, uzunluk) türün ayarına bağlıdır ve serviste denetlenir.
 */
export const saveCreativeInputsSchema = z.object({
  entries: z
    .array(
      z.object({
        typeId: idSchema,
        slot: z.number().int().min(1).max(10),
        value: z.string().max(2000),
      }),
    )
    .min(1, 'En az bir girdi gönder')
    .max(MAX_CREATIVE_ENTRIES),
});
export type SaveCreativeInputsInput = z.infer<typeof saveCreativeInputsSchema>;

/** Hata anahtarı: hangi kutunun hatalı olduğunu söyler ("türKimliği.sıra"). */
export const creativeEntryKey = (typeId: string, slot: number) => `${typeId}.${slot}`;

// ---------------------------------------------------------------------------------------------
// Takım oluşturma ve takım profili (yönerge §10)
// ---------------------------------------------------------------------------------------------

/** İsteğe bağlı tohum: aynı tohum ve aynı kadro aynı dağılımı verir. Verilmezse rastgele bir tohum seçilir. */
export const createGenerationSchema = z.object({
  seed: z.preprocess(blankToUndefined, z.string().trim().min(1).max(64).optional()),
});
export type CreateGenerationInput = z.infer<typeof createGenerationSchema>;

export const moveTeamMemberSchema = z.object({
  participantId: idSchema,
  toTeamId: idSchema,
  reason: reasonSchema,
  /** Taşıma bir takımın kuralını bozacaksa varsayılan olarak reddedilir; bilerek yapılacaksa true gönderilir. */
  acknowledgeRuleBreak: z.boolean().default(false),
});
export type MoveTeamMemberInput = z.infer<typeof moveTeamMemberSchema>;

export const teamNameSchema = z
  .string()
  .trim()
  .min(2, 'Takım adı en az 2 karakter olmalı')
  .max(50, 'Takım adı en fazla 50 karakter olabilir');

const GITHUB_REPOSITORY =
  /^https:\/\/(?:www\.)?github\.com\/([A-Za-z0-9][A-Za-z0-9-]{0,38})\/((?!\.{1,2}$)[A-Za-z0-9._-]{1,100})$/i;
const GITHUB_MESSAGE = 'GitHub depo bağlantısı gir (https://github.com/kullanici/depo)';

/** https://github.com/kullanıcı/depo biçimi; sondaki "/" ve ".git" atılır, sorgu, parça, kapı ve alt yol kabul edilmez. */
export const githubRepositoryUrlSchema = z
  .string()
  .trim()
  .max(200, GITHUB_MESSAGE)
  .transform((value, ctx) => {
    const match = GITHUB_REPOSITORY.exec(value.replace(/\/+$/, '').replace(/\.git$/i, ''));
    if (!match) {
      ctx.addIssue({ code: 'custom', message: GITHUB_MESSAGE });
      return z.NEVER;
    }
    return `https://github.com/${match[1]}/${match[2]}`;
  });

export const updateTeamSchema = z
  .object({
    name: teamNameSchema,
    bio: z.string().trim().max(500, 'Tanıtım en fazla 500 karakter olabilir'),
    repositoryUrl: z.preprocess(blankToNull, githubRepositoryUrlSchema.nullable()),
  })
  .partial()
  .refine(hasAnyKey, NOTHING_TO_SAVE);
export type UpdateTeamInput = z.infer<typeof updateTeamSchema>;

export const updateTeamDutySchema = z.object({
  duty: z.string().trim().max(100, 'Görev en fazla 100 karakter olabilir'),
});
export type UpdateTeamDutyInput = z.infer<typeof updateTeamDutySchema>;
