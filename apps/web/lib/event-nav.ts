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
  { segment: 'ayarlar', label: 'Ayarlar', roles: ['organizer'] },
  { segment: 'kabul', label: 'Kabul ve davet', roles: ['organizer'] },
  { segment: 'girdiler', label: 'Yaratıcı girdi', roles: ['organizer'] },
  { segment: 'takimlar', label: 'Takımlar', roles: ['organizer'] },
  { segment: 'girdilerim', label: 'Girdilerim', roles: ['participant'] },
  { segment: 'takimim', label: 'Takımım', roles: ['participant'] },
];

export function visibleNav(roles: readonly EventRole[], isAdmin: boolean) {
  return EVENT_NAV.filter(
    (item) => item.roles === 'all' || isAdmin || item.roles.some((role) => roles.includes(role)),
  );
}
