import { z } from 'zod';
import { EVENT_STAGES, EVENT_STATUSES, SPONSOR_SUPPORT_KINDS, TIE_BREAKERS } from '../statuses.js';
import {
  blankToNull,
  blankToUndefined,
  httpsUrlSchema,
  idSchema,
  pageQuerySchema,
  reasonSchema,
  toList,
  wholeNumber,
  yesNo,
} from './common.js';
import { optionalDateTimeSchema, dateTimeSchema } from './event-time.js';
import {
  contactEmailSchema,
  eventNameSchema,
  eventYearSchema,
  slugSchema,
  themeTokensSchema,
} from './event.js';

const hasAnyKey = (value: object) => Object.keys(value).length > 0;
const NOTHING_TO_SAVE = 'En az bir alan gönder';

// ---------------------------------------------------------------------------------------------
// Etkinlik bilgileri
// ---------------------------------------------------------------------------------------------

/** Kısa ad (slug) yalnızca taslakken değişir; bu kural serviste denetlenir. */
export const MAX_GAME_BUILD_MB = 50;

export const updateEventSchema = z
  .object({
    name: eventNameSchema,
    slug: slugSchema,
    year: eventYearSchema,
    description: z.string().trim().max(5000),
    location: z.string().trim().max(200),
    contactEmail: contactEmailSchema,
    rules: z.string().trim().max(20_000),
  })
  .partial()
  .refine(hasAnyKey, NOTHING_TO_SAVE);
export type UpdateEventInput = z.infer<typeof updateEventSchema>;

export const archiveEventSchema = z.object({ reason: reasonSchema });

export const adminEventsQuerySchema = pageQuerySchema.extend({
  search: z.preprocess(blankToUndefined, z.string().trim().min(2).max(100).optional()),
  year: z.preprocess(blankToUndefined, z.coerce.number().int().min(2020).max(2100).optional()),
  status: z.preprocess(blankToUndefined, z.enum(EVENT_STATUSES).optional()),
});
export type AdminEventsQuery = z.infer<typeof adminEventsQuerySchema>;

// ---------------------------------------------------------------------------------------------
// Takvim (aşamalar)
// ---------------------------------------------------------------------------------------------

export const EVENT_STAGE_LABELS: Record<(typeof EVENT_STAGES)[number], string> = {
  application: 'Başvuru',
  training: 'Eğitim',
  jam: 'Game Jam',
  results: 'Sonuçlar',
};

const stageWindowSchema = z.object({ startsAt: dateTimeSchema, endsAt: dateTimeSchema });

/**
 * Dört aşamanın hepsi birlikte gönderilir: aşamalar birbirine bağlı olduğu için biri tek başına değişmez.
 * Her aşamada başlangıç < bitiş, bir aşama bitmeden sonrakisi başlamaz.
 */
export const updateStagesSchema = z
  .object({
    application: stageWindowSchema,
    training: stageWindowSchema,
    jam: stageWindowSchema,
    results: stageWindowSchema,
  })
  .superRefine((stages, ctx) => {
    EVENT_STAGES.forEach((stage, index) => {
      const { startsAt, endsAt } = stages[stage];
      if (startsAt >= endsAt) {
        ctx.addIssue({
          code: 'custom',
          path: [stage, 'endsAt'],
          message: 'Bitiş, başlangıçtan sonra olmalı',
        });
      }
      const previous = EVENT_STAGES[index - 1];
      if (previous && stages[previous].endsAt > startsAt) {
        ctx.addIssue({
          code: 'custom',
          path: [stage, 'startsAt'],
          message: `${EVENT_STAGE_LABELS[stage]}, ${EVENT_STAGE_LABELS[previous]} bitmeden başlayamaz`,
        });
      }
    });
  });
export type UpdateStagesInput = z.infer<typeof updateStagesSchema>;

// ---------------------------------------------------------------------------------------------
// Kontenjan
// ---------------------------------------------------------------------------------------------

export const updateQuotaSchema = z.object({
  capacity: wholeNumber(0, 10_000),
  waitlistCapacity: wholeNumber(0, 10_000),
  reason: reasonSchema,
});
export type UpdateQuotaInput = z.infer<typeof updateQuotaSchema>;

// ---------------------------------------------------------------------------------------------
// Kurallar (event_settings). Sınırlar veritabanındaki CHECK kısıtlarıyla aynıdır.
// ---------------------------------------------------------------------------------------------

/** Alan adı: küçük harf, @ olmadan (örn. ogr.baun.edu.tr). */
const emailDomainSchema = z
  .string()
  .trim()
  .toLowerCase()
  .refine((domain) => !domain.includes('@'), 'Alan adını @ olmadan yaz (örn. ogr.ornek.edu.tr)')
  .pipe(
    z
      .string()
      .max(253)
      .regex(
        /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/,
        'Geçerli bir alan adı yaz (örn. ogr.ornek.edu.tr)',
      ),
  );

const unique = <T>(values: T[]) => [...new Set(values)];

const settingsFieldsSchema = z.object({
  // Başvuru
  allowedEmailDomains: z.preprocess(toList, z.array(emailDomainSchema).max(20).transform(unique)),

  // Seçim
  evaluatorsPerApplication: wholeNumber(1, 10),
  scoreThreshold: wholeNumber(0, 100),
  scoreGapAlert: wholeNumber(0, 100),
  priorityClassYears: z.preprocess(
    toList,
    z
      .array(wholeNumber(1, 8))
      .max(8)
      .transform((years) => unique(years).sort((a, b) => a - b)),
  ),
  priorityClassPoints: wholeNumber(0, 100),
  previousRejectionPoints: wholeNumber(0, 100),
  tieBreakers: z.preprocess(
    toList,
    z
      .array(z.enum(TIE_BREAKERS))
      .max(TIE_BREAKERS.length)
      .refine((items) => new Set(items).size === items.length, 'Aynı ölçüt iki kez seçilemez'),
  ),
  selectionResultsAt: optionalDateTimeSchema,
  showWaitlistRank: yesNo,

  // Davet
  invitationHours: wholeNumber(1, 720),
  minResponseHours: wholeNumber(1, 720),
  autoInviteWaitlist: yesNo,
  lastWaitlistInviteAt: optionalDateTimeSchema,
  lastResponseAt: optionalDateTimeSchema,

  // Yoklama
  attendanceThreshold: wholeNumber(0, 100),
  lateCountsAsPercent: wholeNumber(0, 100),
  excusedLeavesDenominator: yesNo,

  // Yaratıcı girdi ve takım
  creativeInputDeadline: optionalDateTimeSchema,
  teamCount: wholeNumber(1, 100),
  programmersPerTeam: wholeNumber(0, 20),
  designersPerTeam: wholeNumber(0, 20),

  // Jüri ve oylama
  juryResultsAt: optionalDateTimeSchema,
  votingStartsAt: optionalDateTimeSchema,
  votingEndsAt: optionalDateTimeSchema,

  // Dosya kotaları (megabayt; veritabanında bayt olarak durur)
  userStorageLimitMb: wholeNumber(1, 1_000_000),
  eventStorageLimitMb: wholeNumber(1, 1_000_000),
  maxGameBuildMb: wholeNumber(1, MAX_GAME_BUILD_MB),
});

/** Ayarların API'deki hali: dosya kotaları megabayt, tarihler Date. */
export type EventSettingsValues = z.output<typeof settingsFieldsSchema>;
type SettingsValues = Partial<EventSettingsValues>;

/**
 * Alanlar arası kurallar. Şema yalnızca gelen alanlara bakar; servis mevcut değerlerle birleştirip
 * aynı fonksiyonu yeniden çalıştırır (yalnızca biri değiştiğinde de kural korunur).
 */
export function settingsProblems(values: SettingsValues): { paths: string[]; message: string }[] {
  const problems: { paths: string[]; message: string }[] = [];
  const { lastWaitlistInviteAt, lastResponseAt, votingStartsAt, votingEndsAt } = values;
  if (lastWaitlistInviteAt && lastResponseAt && lastWaitlistInviteAt >= lastResponseAt) {
    problems.push({
      paths: ['lastWaitlistInviteAt', 'lastResponseAt'],
      message: 'Son yedek daveti, son yanıt tarihinden önce olmalı',
    });
  }
  if (votingStartsAt && votingEndsAt && votingStartsAt >= votingEndsAt) {
    problems.push({
      paths: ['votingEndsAt', 'votingStartsAt'],
      message: 'Oylama bitişi, başlangıcından sonra olmalı',
    });
  }
  const { programmersPerTeam, designersPerTeam } = values;
  if (programmersPerTeam !== undefined && designersPerTeam !== undefined) {
    if (programmersPerTeam + designersPerTeam < 1) {
      problems.push({
        paths: ['designersPerTeam', 'programmersPerTeam'],
        message: 'Bir takımda en az bir kişi olmalı',
      });
    }
  }
  return problems;
}

export const updateSettingsSchema = settingsFieldsSchema
  .partial()
  .refine(hasAnyKey, NOTHING_TO_SAVE)
  .superRefine((values, ctx) => {
    for (const { paths, message } of settingsProblems(values)) {
      ctx.addIssue({ code: 'custom', path: [paths[0]!], message });
    }
  });
export type UpdateSettingsInput = z.infer<typeof updateSettingsSchema>;

// ---------------------------------------------------------------------------------------------
// Tema
// ---------------------------------------------------------------------------------------------

const optionalFileId = z.preprocess(blankToNull, idSchema.nullable()).default(null);

/** Yeni tema sürümü. Görsel kimliği verilirse o etkinliğin, taranmış tema görseli olmalı (serviste denetlenir). */
export const createThemeSchema = themeTokensSchema.extend({
  logoFileId: optionalFileId,
  coverFileId: optionalFileId,
  backgroundFileId: optionalFileId,
});
export type CreateThemeInput = z.infer<typeof createThemeSchema>;

// ---------------------------------------------------------------------------------------------
// SSS ve sponsorlar
// ---------------------------------------------------------------------------------------------

export const faqSchema = z.object({
  question: z.string().trim().min(3, 'Soru en az 3 karakter olmalı').max(300),
  answer: z.string().trim().min(1, 'Cevabı yaz').max(3000),
});
export const updateFaqSchema = faqSchema.partial().refine(hasAnyKey, NOTHING_TO_SAVE);

/**
 * Bir etkinliğe eklenebilecek en çok SSS ya da sponsor sayısı. Sıralama isteği bütün kayıtları taşıdığı için
 * ekleme sınırı sıralama sınırıyla aynı olmalı: aksi halde 201. kayıttan sonra sıralama hiç yapılamaz.
 */
export const MAX_ORDERED_ITEMS = 200;

/** Sıralama: etkinliğin bütün kayıtları, yeni sırasıyla. Eksik ya da fazla kimlik reddedilir. */
export const reorderSchema = z.object({
  ids: z
    .array(idSchema)
    .max(MAX_ORDERED_ITEMS)
    .refine((ids) => new Set(ids).size === ids.length, 'Aynı kayıt iki kez yazılamaz'),
});

/**
 * Para kuruş olarak tam sayı tutulur. API'ye JSON'da gelen sayı kuruştur; formdaki metin ise
 * lira olarak yazılır ("1500" ya da "1500,50") ve burada kuruşa çevrilir. Ondalık sayı hiç kullanılmaz.
 */
function kurusFromInput(value: unknown) {
  if (typeof value !== 'string') return value;
  // Yalnızca baştaki ve sondaki boşluk atılır: "15 00" gibi araya girmiş boşluk 1500 olmaz, hata verir.
  const text = value.trim();
  if (text === '') return null;
  const match = /^(\d{1,12})(?:[.,](\d{1,2}))?$/.exec(text);
  if (!match) return Number.NaN;
  return Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
}

export const amountKurusSchema = z.preprocess(
  kurusFromInput,
  z
    .number({ error: 'Tutarı 1500 ya da 1500,50 biçiminde yaz' })
    .int()
    .min(0, 'Tutar eksi olamaz')
    .max(1_000_000_000_000, 'Tutar çok büyük')
    .nullable(),
);

export const sponsorSchema = z.object({
  name: z.string().trim().min(2, 'Sponsor adı en az 2 karakter olmalı').max(120),
  tier: z.string().trim().max(60).default(''),
  websiteUrl: z.preprocess(blankToNull, httpsUrlSchema.nullable()).default(null),
  logoFileId: optionalFileId,
  supportKind: z.enum(SPONSOR_SUPPORT_KINDS).default('in_kind'),
  /** Yalnızca organizatör görür; herkese açık sayfaya hiçbir koşulda girmez. */
  amountKurus: amountKurusSchema.default(null),
  supportNote: z.string().trim().max(1000).default(''),
});
export type SponsorInput = z.infer<typeof sponsorSchema>;
export const updateSponsorSchema = z
  .object({
    name: sponsorSchema.shape.name,
    tier: z.string().trim().max(60),
    websiteUrl: z.preprocess(blankToNull, httpsUrlSchema.nullable()),
    logoFileId: z.preprocess(blankToNull, idSchema.nullable()),
    supportKind: z.enum(SPONSOR_SUPPORT_KINDS),
    amountKurus: amountKurusSchema,
    supportNote: z.string().trim().max(1000),
  })
  .partial()
  .refine(hasAnyKey, NOTHING_TO_SAVE);
