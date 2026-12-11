import { sql } from 'drizzle-orm';
import type { DbOrTx } from '../db/client.js';

const ISTANBUL = new Intl.DateTimeFormat('tr-TR', {
  timeZone: 'Europe/Istanbul',
  dateStyle: 'medium',
  timeStyle: 'short',
});

/** Hata mesajlarında gösterilen zaman: veritabanında UTC durur, kullanıcı İstanbul saatini görür. */
export const formatIstanbul = (date: Date) => ISTANBUL.format(date);

/**
 * Şimdiki zaman, uygulama sunucusunun değil veritabanının saatidir: bütün karşılaştırmalar aynı saati kullanır.
 * Drizzle'ın ham sorgusu timestamptz'yi PostgreSQL metni olarak döndürür ("2026-12-11 10:00:00.123+00");
 * bu metnin biçimi oturum saat dilimine bağlıdır ve her tarayıcı onu okumaz. Bu yüzden saat veritabanında UTC ve
 * ISO 8601 biçiminde yazdırılır, burada gerçek Date'e çevrilir; JSON'a her zaman ISO olarak serileşir.
 */
export async function databaseNow(db: DbOrTx): Promise<Date> {
  const { rows } = await db.execute<{ now: string | Date }>(
    sql`select to_char(clock_timestamp() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as now`,
  );
  const value = rows[0]?.now;
  const now = value instanceof Date ? value : new Date(value ?? Number.NaN);
  if (Number.isNaN(now.getTime())) throw new Error('Veritabanı saati okunamadı');
  return now;
}
