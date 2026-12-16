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
