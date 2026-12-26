import type { ApplicationStatus, EventStatus, UserStatus } from '@gamejam/shared';

export const USER_STATUS_LABELS: Record<UserStatus, string> = {
  pending: 'Etkinleştirme bekliyor',
  active: 'Etkin',
  disabled: 'Pasif',
};

export const EVENT_STATUS_LABELS: Record<EventStatus, string> = {
  draft: 'Taslak',
  published: 'Yayında',
  archived: 'Arşivde',
};

/** Organizatörün gördüğü durumlar: kısa ve gerçektir. */
export const APPLICATION_STATUS_LABELS: Record<ApplicationStatus, string> = {
  draft: 'Taslak',
  submitted: 'Gönderildi',
  ineligible: 'Uygun değil',
  verified: 'Doğrulandı',
  in_review: 'Değerlendirmede',
  selected: 'Asil',
  waitlisted: 'Yedek',
  rejected: 'Seçilmedi',
  invited: 'Davet edildi',
  confirmed: 'Katılım onaylandı',
  declined: 'Daveti reddetti',
  expired: 'Davet süresi doldu',
  quota_filled: 'Kontenjan doldu',
  withdrawn: 'Geri çekildi',
  left: 'Ayrıldı',
  cancelled: 'İptal edildi',
};

/**
 * Adaya gösterilen durum ve ne anlama geldiği. Buraya yalnızca API'nin adaya gösterdiği (visibleApplicationStatus'tan
 * geçmiş) durum verilir; açıklanmamış sonuç zaten "değerlendiriliyor" gelir.
 */
export const APPLICANT_STATUS_TEXT: Record<ApplicationStatus, { label: string; text: string }> = {
  draft: {
    label: 'Taslak',
    text: 'Başvurun henüz gönderilmedi. Son tarihe kadar tamamlayıp gönderebilirsin.',
  },
  submitted: {
    label: 'Gönderildi',
    text: 'Başvurun alındı. Transkriptin organizatörler tarafından kontrol edilecek.',
  },
  verified: {
    label: 'Öğrenci durumun doğrulandı',
    text: 'Transkriptin kontrol edildi. Sonuçlar açıklanana kadar başvurun değerlendirme sırasında bekler.',
  },
  ineligible: {
    label: 'Başvurun uygun bulunmadı',
    text: 'Başvurun koşulları karşılamadığı için değerlendirmeye alınmadı. Ayrıntı için organizatörle iletişime geç.',
  },
  in_review: {
    label: 'Değerlendiriliyor',
    text: 'Başvurun değerlendiriliyor. Sonuçlar açıklandığında e-posta alacaksın.',
  },
  selected: { label: 'Asil listedesin', text: 'Tebrikler, seçildin! Katılım davetin e-postana gelecek.' },
  waitlisted: { label: 'Yedek listedesin', text: 'Bir yer açılırsa e-postana katılım daveti gelecek.' },
  rejected: {
    label: 'Bu yıl seçilemedin',
    text: 'İlgin için teşekkür ederiz. Gelecek yıl yeniden başvurursan bu başvurun değerlendirmede dikkate alınır.',
  },
  invited: { label: 'Davet edildin', text: 'Katılım davetini e-postandaki bağlantıdan yanıtla.' },
  confirmed: { label: 'Katılımın onaylandı', text: 'Etkinlikte görüşmek üzere!' },
  declined: { label: 'Daveti reddettin', text: 'Katılım davetini reddettin; başvurun kapandı.' },
  expired: {
    label: 'Davet süresi doldu',
    text: 'Davetini süresi içinde yanıtlamadığın için yerin başkasına geçti.',
  },
  quota_filled: { label: 'Kontenjan doldu', text: 'Yedek davetleri sona erdi ve kontenjan doldu.' },
  withdrawn: {
    label: 'Başvurunu geri çektin',
    text: 'Bu etkinlik için yeniden başvuru yapılamaz. Gerekirse organizatörle iletişime geç.',
  },
  left: { label: 'Etkinlikten ayrıldın', text: 'Etkinlikten ayrıldığın kaydedildi.' },
  cancelled: { label: 'Katılımın iptal edildi', text: 'Katılımın organizatör tarafından iptal edildi.' },
};

/** Transkript dosyasının güvenlik taraması: kullanıcının anlayacağı dille. */
export const FILE_SCAN_LABELS: Record<string, string> = {
  quarantined: 'Güvenlik taramasından geçiyor',
  clean: 'Hazır',
  rejected: 'Reddedildi: dosya güvenlik taramasından geçemedi',
  scan_failed: 'Taranamadı',
};

/** Jam'in o anki durumu. */
export const JAM_PHASE_LABELS: Record<'unset' | 'upcoming' | 'open' | 'closed', string> = {
  unset: 'Takvim girilmedi',
  upcoming: 'Henüz başlamadı',
  open: 'Teslim açık',
  closed: 'Süre doldu',
};

/** Organizatörün teslim takibindeki durum. */
export const SUBMISSION_STATE_LABELS: Record<'submitted' | 'waiting' | 'late', string> = {
  submitted: 'Teslim etti',
  waiting: 'Bekleniyor',
  late: 'Teslim etmedi, süre doldu',
};

export const GAME_STATUS_LABELS: Record<'draft' | 'published' | 'unpublished', string> = {
  draft: 'Yayımlanmadı',
  published: 'Yayında',
  unpublished: 'Yayından kaldırıldı',
};

export const GAME_VERSION_STATUS_LABELS: Record<'processing' | 'ready' | 'invalid', string> = {
  processing: 'İşleniyor',
  ready: 'Hazır',
  invalid: 'Geçersiz',
};

/** Dosya boyutu: "2,4 MB". */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} MB`;
}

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
