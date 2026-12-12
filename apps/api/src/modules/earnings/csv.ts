import { formatIstanbul } from '../../common/time.js';
import type { LedgerEntry } from './earnings.service.js';

const ROLE_TEXT = { instructor: 'Eğitmen', assistant: 'Yardımcı eğitmen' } as const;
const STATUS_TEXT = { pending: 'Bekliyor', approved: 'Onaylandı', paid: 'Ödendi' } as const;

/** 123450 → "1234,50" (Excel'in Türkçe ayarında sayı olarak okunur; binlik ayracı yok). */
export const decimalKurus = (kurus: number) =>
  `${kurus < 0 ? '-' : ''}${Math.floor(Math.abs(kurus) / 100)},${String(Math.abs(kurus) % 100).padStart(2, '0')}`;

/**
 * Hücre metni. Başında = + - @ olan metin Excel'de formül sayılır; kişinin adı gibi dışarıdan gelen değer
 * formül çalıştıramasın diye başına ' konur. Sayılar (tutarlar) bu işleme girmez.
 */
export function textCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replaceAll('"', '""')}"`;
}

const HEADER = [
  'Kişi',
  'Rol',
  'Eğitim',
  'Eğitim tarihi',
  'Planlanan (dk)',
  'Gerçekleşen (dk)',
  'Onaylanan (dk)',
  'Güncel süre (dk)',
  'Saatlik ücret (TL)',
  'Onaylı tutar (TL)',
  'Düzeltme farkı (TL)',
  'Toplam (TL)',
  'Durum',
  'Ödeme tarihi',
  'Ödeme açıklaması',
];

/**
 * CSV: noktalı virgülle ayrılır (Türkçe Excel), UTF-8 BOM'lu. Son satır TOPLAM'dır ve "Toplam" sütununun
 * toplamıdır; panelde görünen etkinlik maliyetiyle aynı sayıdır (ikisi de aynı defterden hesaplanır).
 */
export function buildCsv(entries: readonly LedgerEntry[], eventCostKurus: number): string {
  const number = (value: number | null) => (value === null ? '' : String(value));
  const money = (value: number | null) => (value === null ? '' : decimalKurus(value));
  const lines = [HEADER.map(textCell).join(';')];
  for (const entry of entries) {
    lines.push(
      [
        textCell(entry.userName),
        textCell(ROLE_TEXT[entry.role]),
        textCell(entry.trainingTitle),
        textCell(formatIstanbul(entry.trainingStartsAt)),
        number(entry.plannedMinutes),
        number(entry.actualMinutes),
        number(entry.approvedMinutes),
        number(entry.effectiveMinutes),
        money(entry.hourlyRateKurus),
        money(entry.amountKurus),
        money(entry.status === 'pending' ? null : entry.adjustmentKurus),
        money(entry.totalKurus),
        textCell(STATUS_TEXT[entry.status]),
        textCell(entry.paidAt ? formatIstanbul(entry.paidAt) : ''),
        textCell(entry.paymentNote ?? ''),
      ].join(';'),
    );
  }
  lines.push(
    [textCell('TOPLAM'), ...Array<string>(10).fill(''), decimalKurus(eventCostKurus), '', '', ''].join(';'),
  );
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}
