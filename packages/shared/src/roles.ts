/**
 * Etkinliğe bağlı roller. Rol kişide değil "kişi + etkinlik" çiftinde durur:
 * aynı kişi 2026'da katılımcı, 2027'de jüri olabilir.
 *
 * Sistem yöneticisi bu listede yok: tek global roldür (users.is_admin).
 * Başvuru sahibi ve ziyaretçi de yok: başvuru sahibi yalnızca kendi başvurusuna bağlı
 * bir oturumla, ziyaretçi oturumsuz gelir.
 */
export const EVENT_ROLES = ['organizer', 'instructor', 'assistant', 'jury', 'participant'] as const;
export type EventRole = (typeof EVENT_ROLES)[number];

export const EVENT_ROLE_LABELS: Record<EventRole, string> = {
  organizer: 'Organizatör',
  instructor: 'Eğitmen',
  assistant: 'Yardımcı eğitmen',
  jury: 'Jüri',
  participant: 'Katılımcı',
};

/** Organizatörün elle verebildiği roller. Katılımcı rolü yalnızca katılım onayıyla kazanılır. */
export const ASSIGNABLE_EVENT_ROLES = ['organizer', 'instructor', 'assistant', 'jury'] as const;
export type AssignableEventRole = (typeof ASSIGNABLE_EVENT_ROLES)[number];
