import { z } from 'zod';
import { CATEGORIES, type ApplicationStatus } from '../statuses.js';
import { reasonSchema } from './common.js';

/** Daveti kabul ederken kurallar ve devam koşulu onaylanmak zorunda. */
export const acceptInvitationSchema = z.object({
  acceptRules: z.literal(true, 'Katılmak için kuralları ve devam koşulunu onaylaman gerekiyor'),
});
export type AcceptInvitationInput = z.infer<typeof acceptInvitationSchema>;

export const inviteNextSchema = z.object({ category: z.enum(CATEGORIES) });
export type InviteNextInput = z.infer<typeof inviteNextSchema>;

export const extendInvitationSchema = z.object({
  hours: z.number().int().min(1, 'En az 1 saat').max(168, 'En çok 168 saat (7 gün)'),
  reason: reasonSchema,
});
export type ExtendInvitationInput = z.infer<typeof extendInvitationSchema>;

export const cancelParticipantSchema = z.object({ reason: reasonSchema });
export type CancelParticipantInput = z.infer<typeof cancelParticipantSchema>;

export const leaveEventSchema = z.object({ reason: z.string().trim().max(500).default('') });
export type LeaveEventInput = z.infer<typeof leaveEventSchema>;

/**
 * Başvuru sahibinin gördüğü durum. Sonuçlar açıklanmadan seçim sonucu hiçbir yüzeyde görünmez
 * (API, bildirim, e-posta): bu durumlar "değerlendiriliyor" olarak gösterilir.
 */
export function visibleApplicationStatus(
  status: ApplicationStatus,
  resultsPublished: boolean,
): ApplicationStatus {
  if (resultsPublished) return status;
  return status === 'selected' || status === 'waitlisted' || status === 'rejected' ? 'in_review' : status;
}
