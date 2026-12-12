import { z } from 'zod';
import { blankToNull } from './common.js';

/** Türkiye'de yaz/kış saati uygulaması yok: İstanbul saati her zaman UTC+3. */
export const ISTANBUL_OFFSET_MS = 3 * 60 * 60 * 1000;

const LOCAL = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/;
const WITH_OFFSET = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?(Z|[+-]\d{2}:\d{2})$/;

/**
 * 31 Şubat ya da 10:59:60 gibi değerler Date'te sessizce bir sonraki güne/dakikaya kayar;
 * gün, saat, dakika ve saniyenin aynı kaldığı doğrulanır.
 */
function isRealDate([year, month, day, hour, minute, second]: number[]) {
  const check = new Date(Date.UTC(year!, month! - 1, day!, hour!, minute!, second!));
  return (
    check.getUTCFullYear() === year &&
    check.getUTCMonth() === month! - 1 &&
    check.getUTCDate() === day &&
    check.getUTCHours() === hour &&
    check.getUTCMinutes() === minute &&
    check.getUTCSeconds() === second
  );
}

/**
 * Tarih ve saat. İki biçim kabul edilir:
 * - "2026-03-01T10:00": tarayıcının datetime-local kutusu; İstanbul saati olarak yorumlanır.
 * - "2026-03-01T07:00:00Z" (ya da +03:00 gibi sapmalı): API istemcilerinin gönderdiği biçim.
 * Çıktı Date'tir; veritabanına UTC olarak yazılır.
 */
export const dateTimeSchema = z.string().transform((raw, ctx) => {
  const value = raw.trim();
  const invalid = (message: string) => {
    ctx.issues.push({ code: 'custom', message, input: raw });
    return z.NEVER;
  };
  if (value === '') return invalid('Tarih ve saati seç');

  const local = LOCAL.exec(value);
  const match = local ?? WITH_OFFSET.exec(value);
  if (!match) return invalid('Tarihi gün, ay, yıl ve saat olarak gir');
  // Yıl, ay, gün, saat, dakika, saniye (saniye yazılmadıysa 0).
  const parts = match.slice(1, 7).map((part) => Number(part ?? 0));
  if (!isRealDate(parts)) return invalid('Böyle bir tarih yok');

  const date = local
    ? new Date(
        Date.UTC(parts[0]!, parts[1]! - 1, parts[2]!, parts[3]!, parts[4]!, parts[5]!) - ISTANBUL_OFFSET_MS,
      )
    : new Date(value);
  if (Number.isNaN(date.getTime())) return invalid('Böyle bir tarih yok');
  // Yıl sınırı İstanbul saatine göre denetlenir: aynı an iki biçimde de aynı sonucu alır.
  const year = new Date(date.getTime() + ISTANBUL_OFFSET_MS).getUTCFullYear();
  if (year < 2020 || year > 2100) return invalid('Yıl 2020 ile 2100 arasında olmalı');
  return date;
});

/** Boş bırakılabilen tarih: boş kutu "tarih yok" (null) demektir. */
export const optionalDateTimeSchema = z.preprocess(blankToNull, dateTimeSchema.nullable());
