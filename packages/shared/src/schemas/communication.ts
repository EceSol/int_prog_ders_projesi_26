import { z } from 'zod';
import { EVENT_ROLES } from '../roles.js';
import { CERTIFICATE_KINDS } from '../statuses.js';
import { hasNoNul, NUL_MESSAGE, reasonSchema } from './common.js';
import { optionalDateTimeSchema } from './event-time.js';

const content = (limit: number) =>
  z
    .string()
    .normalize('NFC')
    .trim()
    .min(2, 'En az iki karakter gir')
    .max(limit, 'Metin çok uzun')
    .refine(hasNoNul, NUL_MESSAGE);
export const announcementSchema = z.object({
  title: content(120),
  body: content(4000),
  targetRoles: z
    .array(z.enum(EVENT_ROLES))
    .min(1, 'En az bir rol seç')
    .max(EVENT_ROLES.length)
    .transform((roles) => [...new Set(roles)]),
  isPublic: z.boolean().default(false),
  sendEmail: z.boolean().default(false),
  publishAt: optionalDateTimeSchema.default(null),
});
export type AnnouncementInput = z.infer<typeof announcementSchema>;

export const ANNOUNCEMENT_EMAIL_TEMPLATE_VARIABLES = ['name', 'eventName', 'title', 'body', 'url'] as const;
export const ANNOUNCEMENT_EMAIL_SUBJECT_MAX = 200;
export const ANNOUNCEMENT_EMAIL_BODY_MAX = 8000;

// Bir değişken 4.000 karakterlik duyuru metnini yerleştirebilir.
const templateVariablesMax = 32;
const emailTemplateTokens = new RegExp(
  String.raw`\{\{[ \t]*(?:${ANNOUNCEMENT_EMAIL_TEMPLATE_VARIABLES.join('|')})[ \t]*\}\}(?!\})|(\{\{|\{%|%\}|\}\})`,
  'g',
);

function emailTemplateContent(limit: number) {
  return z
    .string()
    .normalize('NFC')
    .trim()
    .min(1, 'Metin boş olamaz')
    .max(limit, 'Metin çok uzun')
    .refine(hasNoNul, NUL_MESSAGE)
    .superRefine((value, ctx) => {
      let count = 0;
      for (const [, invalidDelimiter] of value.matchAll(emailTemplateTokens)) {
        if (invalidDelimiter) {
          ctx.addIssue({
            code: 'custom',
            message: 'Şablonda yalnızca izin verilen değişkenler kullanılabilir.',
          });
          return;
        }
        count++;
      }
      if (count > templateVariablesMax)
        ctx.addIssue({
          code: 'custom',
          message: `Bu alanda en fazla ${templateVariablesMax} değişken kullanılabilir.`,
        });
    });
}

export const announcementEmailTemplateSchema = z.strictObject({
  subject: z
    .string()
    .refine((value) => !/[\r\n\v\f\u0085\u2028\u2029]/u.test(value), 'Konu tek satır olmalıdır.')
    .pipe(emailTemplateContent(ANNOUNCEMENT_EMAIL_SUBJECT_MAX)),
  body: emailTemplateContent(ANNOUNCEMENT_EMAIL_BODY_MAX),
});
export type AnnouncementEmailTemplateInput = z.infer<typeof announcementEmailTemplateSchema>;
export type AnnouncementEmailTemplate = AnnouncementEmailTemplateInput & { custom: boolean };

export type CertificateKind = (typeof CERTIFICATE_KINDS)[number];
export const CERTIFICATE_LABELS: Record<CertificateKind, string> = {
  participant: 'Katılım',
  instructor: 'Eğitmen',
  assistant: 'Yardımcı eğitmen',
  jury: 'Jüri',
  award: 'Ödül',
};
export const certificateTemplateSchema = z
  .object({
    kind: z.enum(CERTIFICATE_KINDS),
    title: content(80),
    body: content(450),
    minAttendance: z.number().int().min(0).max(100).nullable().default(null),
  })
  .refine((v) => v.kind === 'participant' || v.minAttendance === null, {
    message: 'Devam eşiği yalnızca katılımcılar için geçerlidir.',
  });
export type CertificateTemplateInput = z.infer<typeof certificateTemplateSchema>;
export const revokeCertificateSchema = z.object({ reason: reasonSchema });
export const serialSchema = z.string().regex(/^[a-f0-9]{32}$/);
