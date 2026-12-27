/**
 * Durum değerleri. Aynı listeler veritabanındaki CHECK kısıtlarını da üretir
 * (apps/api/src/db/schema), yani kodla veritabanı birbirinden ayrı düşemez.
 */

/** pending: henüz parolası yok (başvuru sahibi ya da davetli) · active: tam hesap · disabled: pasif */
export const USER_STATUSES = ['pending', 'active', 'disabled'] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

/** applicant: yalnızca kendi başvurusunu gören kısa oturum · full: parolayla açılan tam oturum */
export const SESSION_SCOPES = ['applicant', 'full'] as const;
export type SessionScope = (typeof SESSION_SCOPES)[number];

export const TOKEN_PURPOSES = ['applicant_sign_in', 'account_activation', 'password_reset'] as const;
export type TokenPurpose = (typeof TOKEN_PURPOSES)[number];

export const EVENT_STATUSES = ['draft', 'published', 'archived'] as const;
export type EventStatus = (typeof EVENT_STATUSES)[number];

export const EVENT_STAGES = ['application', 'training', 'jam', 'results'] as const;
export type EventStage = (typeof EVENT_STAGES)[number];

export const CATEGORIES = ['programmer', 'designer'] as const;
export type Category = (typeof CATEGORIES)[number];
export const CATEGORY_LABELS: Record<Category, string> = { programmer: 'Programcı', designer: 'Tasarımcı' };

export const APPLICATION_STATUSES = [
  'draft', // taslak
  'submitted', // gönderildi
  'ineligible', // uygun değil (son)
  'verified', // öğrenci durumu doğrulandı
  'in_review', // değerlendirmede
  'selected', // asil
  'waitlisted', // yedek
  'rejected', // seçimde ret (son)
  'invited', // davet edildi
  'confirmed', // onayladı, katılımcı
  'declined', // daveti reddetti (son)
  'expired', // davet süresi doldu
  'quota_filled', // yedekte kaldı, kontenjan doldu (son)
  'withdrawn', // geri çekildi (son)
  'left', // onaydan sonra ayrıldı (son)
  'cancelled', // organizatör iptal etti (son)
] as const;
export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];

/**
 * Başvuru durum makinesi: hangi durumdan hangisine geçilebilir.
 * expired → invited: süresi dolan davet yeniden açılmaz, yer ve sıra uygunsa yeni davet çıkar.
 * rejected → withdrawn: sonuçlar açıklanmadan ret adaya "değerlendiriliyor" görünür ve geri çekilebilir görünür;
 * geri çekme asil, yedek ve ret için aynı çalışsın diye. Açıklanmış retten geri çekme API'de ayrıca reddedilir.
 */
export const APPLICATION_TRANSITIONS: Record<ApplicationStatus, readonly ApplicationStatus[]> = {
  draft: ['submitted', 'withdrawn'],
  submitted: ['verified', 'ineligible', 'withdrawn'],
  ineligible: [],
  verified: ['in_review', 'submitted', 'ineligible', 'withdrawn'],
  in_review: ['selected', 'waitlisted', 'rejected', 'withdrawn'],
  selected: ['invited', 'waitlisted', 'withdrawn'],
  waitlisted: ['invited', 'selected', 'quota_filled', 'withdrawn'],
  rejected: ['withdrawn'],
  invited: ['confirmed', 'declined', 'expired', 'withdrawn'],
  confirmed: ['left', 'cancelled'],
  declined: [],
  expired: ['invited'],
  quota_filled: [],
  withdrawn: [],
  left: [],
  cancelled: [],
};

export function canTransition(from: ApplicationStatus, to: ApplicationStatus): boolean {
  return APPLICATION_TRANSITIONS[from].includes(to);
}

export const FORM_FIELD_TYPES = [
  'short_text',
  'long_text',
  'number',
  'select',
  'multi_select',
  'checkbox',
  'url',
] as const;
export type FormFieldType = (typeof FORM_FIELD_TYPES)[number];

export const CRITERIA_KINDS = ['selection', 'jury'] as const;
export const CRITERIA_SET_STATUSES = ['draft', 'active', 'retired'] as const;
export const ASSIGNMENT_STATUSES = ['pending', 'submitted', 'recused'] as const;
export const SELECTION_LIST_STATUSES = ['draft', 'final', 'superseded'] as const;
export const SELECTION_OUTCOMES = ['selected', 'waitlisted', 'rejected'] as const;
export const INVITATION_STATUSES = ['pending', 'accepted', 'declined', 'expired', 'revoked'] as const;
export const TIE_BREAKERS = ['priority', 'gpa', 'submitted_at'] as const;

export const FILE_PURPOSES = [
  'transcript',
  'theme_image',
  'sponsor_logo',
  'training_material',
  'team_logo',
  'game_image',
  'media_photo',
  'game_build',
  'certificate',
] as const;
export type FilePurpose = (typeof FILE_PURPOSES)[number];
/** quarantined: tarama bekliyor · clean: kullanılabilir · rejected: zararlı/izinsiz · scan_failed: tarama yapılamadı */
export const FILE_STATUSES = ['quarantined', 'clean', 'rejected', 'scan_failed'] as const;
export const FILE_AREAS = ['private', 'public', 'games'] as const;

/** accepted: SMTP sunucusu kabul etti (teslim garantisi değil) · uncertain: bağlantı yanıt gelmeden koptu */
export const EMAIL_STATUSES = ['queued', 'sending', 'accepted', 'failed', 'uncertain'] as const;
export type EmailStatus = (typeof EMAIL_STATUSES)[number];

export const PARTICIPANT_STATUSES = ['active', 'left', 'cancelled'] as const;
export const TRAINING_STATUSES = ['planned', 'completed', 'cancelled'] as const;
export const TRAINING_STAFF_ROLES = ['instructor', 'assistant'] as const;
export const MATERIAL_KINDS = ['note', 'slides', 'pdf', 'source_code', 'video', 'link'] as const;
export const EARNING_STATUSES = ['pending', 'approved', 'paid'] as const;
export const ATTENDANCE_STATUSES = ['present', 'late', 'excused', 'absent'] as const;
export const ATTENDANCE_METHODS = ['qr', 'manual'] as const;

export const CREATIVE_INPUT_KINDS = ['concept', 'color', 'sentence'] as const;
export const TEAM_GENERATION_STATUSES = ['preview', 'approved', 'discarded'] as const;
export const TASK_STATUSES = ['todo', 'doing', 'done'] as const;
export const TICKET_STATUSES = ['open', 'in_progress', 'resolved'] as const;
export const GAME_STATUSES = ['draft', 'published', 'unpublished'] as const;
export const GAME_VERSION_STATUSES = ['processing', 'ready', 'invalid'] as const;
export const JURY_EVALUATION_STATUSES = ['draft', 'submitted'] as const;
export const AWARD_KINDS = ['jury', 'public'] as const;

export const SPONSOR_SUPPORT_KINDS = ['cash', 'in_kind'] as const;
export const CERTIFICATE_KINDS = ['participant', 'instructor', 'assistant', 'jury', 'award'] as const;
export const CERTIFICATE_STATUSES = ['valid', 'revoked'] as const;
