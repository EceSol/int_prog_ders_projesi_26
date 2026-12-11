import type { ApplicationStatus, EventStatus } from '@gamejam/shared';

export const EVENT_STATUS_LABELS: Record<EventStatus, string> = {
  draft: 'Taslak',
  published: 'Yayında',
  archived: 'Arşivde',
};

export const APPLICATION_STATUS_LABELS: Record<ApplicationStatus, string> = {
  draft: 'Taslak',
  submitted: 'Gönderildi',
  verified: 'Doğrulandı',
  ineligible: 'Uygun değil',
  in_review: 'Değerlendirmede',
  selected: 'Asil seçildi',
  waitlisted: 'Yedek',
  rejected: 'Reddedildi',
  invited: 'Davet edildi',
  confirmed: 'Katılımı onayladı',
  declined: 'Daveti reddetti',
  expired: 'Davet süresi doldu',
  quota_filled: 'Kontenjan doldu',
  withdrawn: 'Geri çekildi',
  left: 'Ayrıldı',
  cancelled: 'İptal edildi',
};
