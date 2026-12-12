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
  {
    segment: 'egitimler',
    label: 'Eğitimler',
    roles: ['organizer', 'instructor', 'assistant', 'participant'],
  },
  { segment: 'hakedis', label: 'Hakediş', roles: ['organizer', 'instructor', 'assistant'] },
  { segment: 'devam', label: 'Devam', roles: ['organizer', 'participant'] },
];

export function visibleNav(roles: readonly EventRole[], isAdmin: boolean) {
  return EVENT_NAV.filter(
    (item) => item.roles === 'all' || isAdmin || item.roles.some((role) => roles.includes(role)),
  );
}
