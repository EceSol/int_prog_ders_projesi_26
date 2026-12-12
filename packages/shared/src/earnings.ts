/**
 * Hakediş hesabı. Para her yerde kuruş olarak tam sayı tutulur; API ve arayüz aynı kuralları kullanır.
 */

/** Saatlik ücretin üst sınırı (kuruş): 1.000.000 TL. Hesabın güvenli tam sayı aralığında kalmasını da sağlar. */
export const MAX_HOURLY_RATE_KURUS = 100_000_000;
/** Bir hakediş satırındaki süre üst sınırı: 30 gün. */
export const MAX_EARNING_MINUTES = 30 * 24 * 60;

/**
 * Tutar = dakika × saatlik ücret ÷ 60, en yakın kuruşa yuvarlanır; tam yarım kuruşta yukarı ("yarım yukarı").
 * Örnek: 90 dk × 100,01 TL/saat = 15001,5 kuruş → 15002 kuruş. Tam sayı hesabı: kayan nokta hatası olmaz.
 */
export function amountKurus(minutes: number, hourlyRateKurus: number): number {
  if (!Number.isSafeInteger(minutes) || minutes < 0)
    throw new RangeError('Dakika sıfır ya da pozitif tam sayı olmalı');
  if (!Number.isSafeInteger(hourlyRateKurus) || hourlyRateKurus < 0) {
    throw new RangeError('Ücret sıfır ya da pozitif tam sayı olmalı');
  }
  return Math.floor((minutes * hourlyRateKurus + 30) / 60);
}

/** 123450 → "1.234,50 TL". Eksi tutar (düzeltme farkı) "-1.234,50 TL" olur. */
export function formatKurus(kurus: number): string {
  const sign = kurus < 0 ? '-' : '';
  const abs = Math.abs(kurus);
  const whole = Math.floor(abs / 100)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${sign}${whole},${String(abs % 100).padStart(2, '0')} TL`;
}

/** "1.234,50", "1234,5", "1234.50", "100 TL" → kuruş. Anlaşılmayan metin için undefined. */
export function parseLiraToKurus(text: string): number | undefined {
  let value = text.replace(/\s|TL/gi, '');
  if (value.includes(',')) value = value.replaceAll('.', '').replace(',', '.');
  else if (!/^\d+\.\d{1,2}$/.test(value)) value = value.replaceAll('.', '');
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(value);
  if (!match) return undefined;
  const kurus = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
  return Number.isSafeInteger(kurus) ? kurus : undefined;
}

/** Defter satırı: toplamlar yalnızca bu şekilden hesaplanır (kişi toplamı, etkinlik maliyeti, CSV). */
export interface LedgerRow {
  userId: string;
  status: 'pending' | 'approved' | 'paid';
  /** Onay anındaki tutar; onaylanmamış satırda null. */
  amountKurus: number | null;
  /** Bu satırın düzeltme farklarının toplamı. */
  adjustmentKurus: number;
}

/** Bir satırın bugünkü tutarı: onaylı tutar + düzeltme farkları. Onaylanmamış satır henüz borç değildir. */
export function earningTotalKurus(
  row: Pick<LedgerRow, 'status' | 'amountKurus' | 'adjustmentKurus'>,
): number {
  return row.status === 'pending' || row.amountKurus === null ? 0 : row.amountKurus + row.adjustmentKurus;
}

/** Kişi başına toplam (kuruş). */
export function totalsByUser(rows: readonly LedgerRow[]): Map<string, number> {
  const totals = new Map<string, number>();
  for (const row of rows) totals.set(row.userId, (totals.get(row.userId) ?? 0) + earningTotalKurus(row));
  return totals;
}

/** Etkinlik maliyeti = kişi toplamlarının toplamı. */
export function eventCostKurus(rows: readonly LedgerRow[]): number {
  let total = 0;
  for (const value of totalsByUser(rows).values()) total += value;
  return total;
}
