import type { EventRole } from '@gamejam/shared';

export interface EventNavItem {
  /** Etkinlik adresine eklenen parça; boş olan "Bugün" sayfasıdır. */
  segment: string;
  label: string;
  /** Kimin menüsünde görünür. Menüde görünmemek yetki değildir: yetkiyi API denetler. */
  roles: readonly EventRole[] | 'all';
}

/** Sayfası yazılmamış bölüm menüye girmez (site haritası §2). Her modül kendi satırını ekler. */
export const EVENT_NAV: readonly EventNavItem[] = [
  { segment: '', label: 'Bugün', roles: 'all' },
  { segment: 'duyurular', label: 'Duyurular', roles: 'all' },
  { segment: 'paylasimlar', label: 'Paylaşımlar', roles: 'all' },
  { segment: 'e-postalar', label: 'E-postalar', roles: ['organizer'] },
  { segment: 'basvurular', label: 'Başvurular', roles: ['organizer'] },
  { segment: 'secim', label: 'Seçim', roles: ['organizer'] },
  { segment: 'ekip', label: 'Ekip', roles: ['organizer'] },
  { segment: 'ayarlar', label: 'Ayarlar', roles: ['organizer'] },
  { segment: 'kabul', label: 'Kabul ve davet', roles: ['organizer'] },
  {
    segment: 'egitimler',
    label: 'Eğitimler',
    roles: ['organizer', 'instructor', 'assistant', 'participant'],
  },
  { segment: 'hakedis', label: 'Hakediş', roles: ['organizer', 'instructor', 'assistant'] },
  { segment: 'raporlar', label: 'Raporlar', roles: ['organizer'] },
  { segment: 'butce', label: 'Bütçe', roles: ['organizer'] },
  { segment: 'kaynaklar', label: 'Kaynaklar', roles: 'all' },
  { segment: 'gorev-dagilimi', label: 'Görev dağılımı', roles: ['organizer'] },
  { segment: 'devam', label: 'Devam', roles: ['organizer', 'participant'] },
  { segment: 'girdiler', label: 'Yaratıcı girdi', roles: ['organizer'] },
  { segment: 'takimlar', label: 'Takımlar', roles: ['organizer'] },
  { segment: 'girdilerim', label: 'Girdilerim', roles: ['participant'] },
  { segment: 'takimim', label: 'Takımım', roles: ['participant'] },
  { segment: 'destek', label: 'Destek talepleri', roles: ['instructor', 'assistant', 'organizer'] },
  { segment: 'jam', label: 'Jam ve teslim', roles: ['organizer', 'participant'] },
  { segment: 'degerlendirme', label: 'Değerlendirme', roles: ['organizer', 'jury'] },
  { segment: 'belgeler', label: 'Belge yönetimi', roles: ['organizer'] },
];

export function visibleNav(roles: readonly EventRole[], isAdmin: boolean) {
  return EVENT_NAV.filter(
    (item) => item.roles === 'all' || isAdmin || item.roles.some((role) => roles.includes(role)),
  );
}
