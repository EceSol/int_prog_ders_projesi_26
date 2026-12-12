import { ISTANBUL_OFFSET_MS } from '@gamejam/shared';

/** Veritabanında zamanlar UTC durur; ekranda her zaman İstanbul saati gösterilir. */
const DATE_TIME = new Intl.DateTimeFormat('tr-TR', {
  timeZone: 'Europe/Istanbul',
  dateStyle: 'medium',
  timeStyle: 'short',
});
const DATE = new Intl.DateTimeFormat('tr-TR', { timeZone: 'Europe/Istanbul', dateStyle: 'medium' });

export const formatDateTime = (iso: string | Date) => DATE_TIME.format(new Date(iso));
export const formatDate = (iso: string | Date) => DATE.format(new Date(iso));

/** İki zamanı tek satırda yazar: "1 Mar 2027 10:00 – 10 Mar 2027 23:59". */
export const formatRange = (startsAt: string, endsAt: string) =>
  `${formatDateTime(startsAt)} – ${formatDateTime(endsAt)}`;

/** datetime-local kutusunun değeri: İstanbul saatiyle "2027-03-01T10:00". Boş değer boş kutu olur. */
export function toInputValue(iso: string | null | undefined): string {
  if (!iso) return '';
  return new Date(new Date(iso).getTime() + ISTANBUL_OFFSET_MS).toISOString().slice(0, 16);
}
