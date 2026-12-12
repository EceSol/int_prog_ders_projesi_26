import type { EventStatus } from '@gamejam/shared';

export const EVENT_STATUS_LABELS: Record<EventStatus, string> = {
  draft: 'Taslak',
  published: 'Yayında',
  archived: 'Arşivde',
};

export const TRAINING_STATUS_LABELS = {
  planned: 'Planlandı',
  completed: 'Tamamlandı',
  cancelled: 'İptal edildi',
} as const;

export const STAFF_ROLE_LABELS = { instructor: 'Eğitmen', assistant: 'Yardımcı eğitmen' } as const;

export const MATERIAL_KIND_LABELS = {
  note: 'Not',
  slides: 'Sunum',
  pdf: 'PDF',
  source_code: 'Kaynak kodu',
  video: 'Video',
  link: 'Bağlantı',
} as const;

export const EARNING_STATUS_LABELS = { pending: 'Bekliyor', approved: 'Onaylandı', paid: 'Ödendi' } as const;

export const ATTENDANCE_STATUS_LABELS = {
  present: 'Geldi',
  late: 'Geç kaldı',
  excused: 'Mazeretli',
  absent: 'Mazeretsiz',
} as const;
