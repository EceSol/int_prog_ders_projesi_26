/** Tarih ve saatler ekranda her zaman İstanbul saatiyle gösterilir (veritabanında UTC durur). */
const TIME_ZONE = 'Europe/Istanbul';

const dayText = new Intl.DateTimeFormat('tr-TR', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  timeZone: TIME_ZONE,
});
const timeText = new Intl.DateTimeFormat('tr-TR', {
  hour: '2-digit',
  minute: '2-digit',
  timeZone: TIME_ZONE,
});
const dateTimeText = new Intl.DateTimeFormat('tr-TR', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: TIME_ZONE,
});
const dateText = new Intl.DateTimeFormat('tr-TR', { dateStyle: 'medium', timeZone: TIME_ZONE });
const dayKeyText = new Intl.DateTimeFormat('en-CA', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  timeZone: TIME_ZONE,
});
const localParts = new Intl.DateTimeFormat('en-GB', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: TIME_ZONE,
});

export const formatDay = (iso: string) => dayText.format(new Date(iso));
export const formatTime = (iso: string) => timeText.format(new Date(iso));
export const formatDateTime = (iso: string) => dateTimeText.format(new Date(iso));
export const formatDate = (iso: string) => dateText.format(new Date(iso));
/** "2026-03-01": günlere göre gruplamak için. */
export const dayKey = (iso: string) => dayKeyText.format(new Date(iso));

/** "10:00 – 12:00" */
export const formatRange = (startsAt: string, endsAt: string) =>
  `${formatTime(startsAt)} – ${formatTime(endsAt)}`;

/** datetime-local kutusunun başlangıç değeri: İstanbul saatiyle "2026-03-01T10:00". */
export function toLocalInput(iso: string): string {
  const parts = Object.fromEntries(
    localParts.formatToParts(new Date(iso)).map((part) => [part.type, part.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}

/** 150 → "2 sa 30 dk" */
export function formatMinutes(minutes: number | null): string {
  if (minutes === null) return '—';
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `${rest} dk`;
  return rest === 0 ? `${hours} sa` : `${hours} sa ${rest} dk`;
}

/** 72.5 → "%72,5" (oran yoksa "—") */
export const formatPercent = (value: number | null) =>
  value === null ? '—' : `%${value.toLocaleString('tr-TR', { maximumFractionDigits: 1 })}`;

/** Başlangıç anı geçti mi? Bileşenlerin içinde Date.now() çağrılmasın diye burada. */
export const hasStarted = (iso: string) => new Date(iso).getTime() <= Date.now();
