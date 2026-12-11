import { z } from 'zod';
import { APPLICATION_STATUSES, CATEGORIES, FORM_FIELD_TYPES, type FormFieldType } from '../statuses.js';
import { fullNameSchema } from './account.js';
import {
  blankToNull,
  blankToUndefined,
  emailSchema,
  httpsUrlSchema,
  idSchema,
  pageQuerySchema,
  reasonSchema,
  wholeNumber,
} from './common.js';

/**
 * KVKK aydınlatma metni. Başvuru formu metni gösterir, onaylanan SÜRÜM başvuruya yazılır:
 * metin değişirse eski onay hangi metne verildiği ayırt edilerek saklanır.
 * Metin değişince sürüm de değişmeli; adayın onayı sürümü taşıdığı için eski sürümle gönderilen onay reddedilir.
 */
export const CONSENT = {
  version: 'kvkk-2026-1',
  text:
    'Başvuru formunda paylaştığım kişisel verilerin (ad soyad, öğrenci numarası, telefon, e-posta, bölüm, ' +
    'not ortalaması, transkript ve başvuru yanıtları) Balıkesir Üniversitesi Oyun Geliştirme Kampı ve Game Jam ' +
    'organizasyon ekibi tarafından yalnızca başvurumun değerlendirilmesi, öğrenci durumumun doğrulanması ve ' +
    'etkinliğin yürütülmesi amacıyla, 6698 sayılı Kişisel Verilerin Korunması Kanunu kapsamında işlenmesini ' +
    'kabul ediyorum.',
} as const;

/** Başvuru sahibinin kendi başvurusunu değiştirebildiği durumlar. Değerlendirme başlayınca kilitlenir. */
export const APPLICANT_EDITABLE_STATUSES = ['draft', 'submitted', 'verified'] as const;

/** Geri çekilebilen durumlar. Davet edilmiş başvuru "daveti reddet" ile kapanır, bu yoldan değil. */
export const APPLICANT_WITHDRAWABLE_STATUSES = [
  'draft',
  'submitted',
  'verified',
  'in_review',
  'selected',
  'waitlisted',
] as const;

// ---------------------------------------------------------------------------------------------
// Alan kuralları. Boş bırakılan (taslak) alan "değer yok" demektir; gönderimde zorunlular ayrıca denetlenir.
// ---------------------------------------------------------------------------------------------

/** Öğrenci numarası boşluk ve tire olmadan, büyük harfle saklanır: "2023-1370 9056" ile "202313709056" aynı kişidir. */
export const normalizeStudentNo = (value: string) => value.replace(/[\s-]/g, '').toUpperCase();

export const studentNoSchema = z
  .string()
  .transform(normalizeStudentNo)
  .pipe(z.string().regex(/^[0-9A-Z]{5,20}$/, 'Öğrenci numarası 5-20 rakam ya da harften oluşmalı'));

/** Telefon: boşluk, tire ve parantez atılır; baştaki + korunur. */
export const normalizePhone = (value: string) => value.replace(/[\s().-]/g, '');

export const phoneSchema = z
  .string()
  .transform(normalizePhone)
  .pipe(z.string().regex(/^\+?[0-9]{10,15}$/, 'Telefonunu alan koduyla yaz (örn. 0555 123 45 67)'));

/** Not ortalaması 4'lük sistemde, en fazla iki ondalıkla. Formda virgül de kabul edilir (2,85). */
export const gpaSchema = z.preprocess(
  (value) => (typeof value === 'string' ? Number(value.trim().replace(',', '.')) : value),
  z
    .number({ error: 'Not ortalamasını sayı olarak yaz (örn. 2,85)' })
    .min(0, '4’lük sistemde 0 ile 4 arasında olmalı')
    .max(4, '4’lük sistemde 0 ile 4 arasında olmalı')
    .refine((gpa) => Math.abs(gpa * 100 - Math.round(gpa * 100)) < 1e-9, 'En fazla iki ondalık yaz'),
);

/** Kullanıcı adı yerine "@ad" ya da profil bağlantısı yazılırsa ad ayıklanır. */
export const githubUsernameSchema = z
  .string()
  .trim()
  .transform((value) =>
    value
      .replace(/^https?:\/\/(?:www\.)?github\.com\//i, '')
      .replace(/^@/, '')
      .replace(/\/+$/, ''),
  )
  .pipe(
    z
      .string()
      .regex(
        /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/,
        'GitHub kullanıcı adını yaz (örn. ece-sol); harf, rakam ve tire kullanılabilir',
      ),
  );

const splitList = (value: unknown) =>
  value === null
    ? []
    : typeof value === 'string'
      ? value
          .split(/[,;\n]+/)
          .map((item) => item.trim())
          .filter(Boolean)
      : value;

/** Teknoloji listesi: formda virgülle ayrılmış metin, API'de dizi. Aynı teknoloji iki kez yazılırsa tek sayılır. */
export const technologiesSchema = z.preprocess(
  splitList,
  z
    .array(z.string().trim().min(1).max(40, 'Her teknoloji en fazla 40 karakter olabilir'))
    .max(20, 'En fazla 20 teknoloji yaz')
    .transform((items) => {
      const seen = new Set<string>();
      return items.filter((item) => {
        const key = item.toLocaleLowerCase('tr');
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    }),
);

export const CLASS_YEAR_LABELS = [
  'Hazırlık',
  '1. sınıf',
  '2. sınıf',
  '3. sınıf',
  '4. sınıf',
  '5. sınıf',
  '6. sınıf',
];

/** Taslakta her alan isteğe bağlıdır: gönderilmeyen alan değişmez, boş ya da null gönderilen alan temizlenir. */
const draftField = <Schema extends z.ZodType>(schema: Schema) =>
  z.preprocess(blankToNull, schema.nullable()).optional();

export const applicationDraftSchema = z.object({
  category: draftField(z.enum(CATEGORIES, 'Kategori seç')),
  fullName: draftField(fullNameSchema),
  studentNo: draftField(studentNoSchema),
  phone: draftField(phoneSchema),
  facultyId: draftField(idSchema),
  departmentId: draftField(idSchema),
  classYear: draftField(wholeNumber(0, 6)),
  gpa: draftField(gpaSchema),
  githubUsername: draftField(githubUsernameSchema),
  portfolioUrl: draftField(z.string().trim().pipe(httpsUrlSchema)),
  experience: draftField(z.string().trim().max(2000, 'En fazla 2000 karakter yaz')),
  technologies: technologiesSchema.optional(),
  motivation: draftField(z.string().trim().max(3000, 'En fazla 3000 karakter yaz')),
  /** Etkinliğe özel ek soruların yanıtları (alan anahtarı → yanıt). Biçimi servis, form sürümüne göre denetler. */
  extraAnswers: z
    .record(z.string().max(40), z.unknown())
    .refine((answers) => Object.keys(answers).length <= 30, 'Çok fazla yanıt gönderildi')
    .optional(),
  /** Adayın onayladığı aydınlatma metninin sürümü (CONSENT.version). Boş: onay yok. */
  consentVersion: draftField(z.string().max(40)),
});
export type ApplicationDraftInput = z.infer<typeof applicationDraftSchema>;

/** Gönderilmiş bir başvuruda boş olamayan alanlar (veritabanındaki applications_complete_check ile aynı liste). */
export const REQUIRED_APPLICATION_FIELDS = [
  'category',
  'fullName',
  'studentNo',
  'phone',
  'facultyId',
  'departmentId',
  'classYear',
  'gpa',
] as const;

export const APPLICATION_FIELD_LABELS: Record<(typeof REQUIRED_APPLICATION_FIELDS)[number], string> = {
  category: 'Kategori',
  fullName: 'Ad soyad',
  studentNo: 'Öğrenci numarası',
  phone: 'Telefon',
  facultyId: 'Fakülte',
  departmentId: 'Bölüm',
  classYear: 'Sınıf',
  gpa: 'Not ortalaması',
};

export const signInLinkSchema = z.object({ eventId: idSchema, email: emailSchema });
export type SignInLinkInput = z.infer<typeof signInLinkSchema>;

export const withdrawApplicationSchema = z.object({ reason: z.string().trim().max(500).default('') });
export type WithdrawApplicationInput = z.infer<typeof withdrawApplicationSchema>;

// ---------------------------------------------------------------------------------------------
// Organizatör: liste, uygun değil, belge talebi
// ---------------------------------------------------------------------------------------------

export const applicationsQuerySchema = pageQuerySchema.extend({
  status: z.preprocess(blankToUndefined, z.enum(APPLICATION_STATUSES).optional()),
  category: z.preprocess(blankToUndefined, z.enum(CATEGORIES).optional()),
  search: z.preprocess(blankToUndefined, z.string().trim().min(2).max(100).optional()),
});
export type ApplicationsQuery = z.infer<typeof applicationsQuerySchema>;

/** Doğrulama, organizatörün incelediği dosyaya bağlıdır: aday bu arada dosyayı değiştirdiyse doğrulama reddedilir. */
export const verifyApplicationSchema = z.object({ fileId: idSchema.optional() });
export type VerifyApplicationInput = z.infer<typeof verifyApplicationSchema>;

export const markIneligibleSchema = z.object({ reason: reasonSchema });
export type MarkIneligibleInput = z.infer<typeof markIneligibleSchema>;

export const documentRequestSchema = z.object({
  reason: reasonSchema,
  /** Adayın belgeyi yeniden yükleyebileceği süre (saat). */
  hours: wholeNumber(1, 168),
});
export type DocumentRequestInput = z.infer<typeof documentRequestSchema>;

// ---------------------------------------------------------------------------------------------
// Başvuru formunun etkinliğe özel ek soruları (sürümlü)
// ---------------------------------------------------------------------------------------------

export const FORM_FIELD_TYPE_LABELS: Record<FormFieldType, string> = {
  short_text: 'Kısa yanıt',
  long_text: 'Uzun yanıt',
  number: 'Sayı',
  select: 'Tek seçim',
  multi_select: 'Çoklu seçim',
  checkbox: 'Onay kutusu',
  url: 'Bağlantı (https)',
};

export const CHOICE_FIELD_TYPES: readonly FormFieldType[] = ['select', 'multi_select'];
export const MAX_FORM_FIELDS = 20;

export const formFieldSchema = z
  .object({
    /** Yanıtın saklandığı ad. Sürüm içinde benzersiz; küçük harf, rakam ve alt çizgi. */
    key: z
      .string()
      .trim()
      .regex(
        /^[a-z][a-z0-9_]{0,39}$/,
        'Anahtar küçük harfle başlamalı; küçük harf, rakam ve alt çizgi kullan',
      ),
    label: z.string().trim().min(2, 'Soru en az 2 karakter olmalı').max(200),
    helpText: z.string().trim().max(500).default(''),
    type: z.enum(FORM_FIELD_TYPES, 'Soru türünü seç'),
    required: z.boolean().default(false),
    options: z.array(z.string().trim().min(1, 'Boş seçenek olamaz').max(100)).max(30).default([]),
  })
  .superRefine((field, ctx) => {
    const isChoice = CHOICE_FIELD_TYPES.includes(field.type);
    if (isChoice && field.options.length < 2) {
      ctx.addIssue({ code: 'custom', path: ['options'], message: 'En az iki seçenek yaz' });
    }
    if (!isChoice && field.options.length > 0) {
      ctx.addIssue({ code: 'custom', path: ['options'], message: 'Bu türde seçenek olmaz' });
    }
    if (
      new Set(field.options.map((option) => option.toLocaleLowerCase('tr'))).size !== field.options.length
    ) {
      ctx.addIssue({ code: 'custom', path: ['options'], message: 'Aynı seçenek iki kez yazılmış' });
    }
  });
export type FormFieldInput = z.infer<typeof formFieldSchema>;

/** Yeni form sürümü: alanların tamamı yeniden gönderilir (alan sırası = dizideki sıra). */
export const createFormVersionSchema = z
  .object({
    fields: z.array(formFieldSchema).max(MAX_FORM_FIELDS, `En fazla ${MAX_FORM_FIELDS} soru eklenebilir`),
  })
  .superRefine((form, ctx) => {
    const seen = new Set<string>();
    form.fields.forEach((field, index) => {
      if (seen.has(field.key)) {
        ctx.addIssue({
          code: 'custom',
          path: ['fields', index, 'key'],
          message: 'Bu anahtar başka bir soruda kullanılıyor',
        });
      }
      seen.add(field.key);
    });
  });
export type CreateFormVersionInput = z.infer<typeof createFormVersionSchema>;
