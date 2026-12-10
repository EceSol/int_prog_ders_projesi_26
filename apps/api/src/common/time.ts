import { sql } from 'drizzle-orm';
import type { DbOrTx } from '../db/client.js';

const ISTANBUL = new Intl.DateTimeFormat('tr-TR', {
  timeZone: 'Europe/Istanbul',
  dateStyle: 'medium',
  timeStyle: 'short',
});

/** Hata mesajlarında gösterilen zaman: veritabanında UTC durur, kullanıcı İstanbul saatini görür. */
export const formatIstanbul = (date: Date) => ISTANBUL.format(date);

/** Şimdiki zaman, uygulama sunucusunun değil veritabanının saatidir: bütün karşılaştırmalar aynı saati kullanır. */
export async function databaseNow(db: DbOrTx): Promise<Date> {
  const { rows } = await db.execute<{ now: Date }>(sql`select clock_timestamp() as now`);
  const now = rows[0]?.now;
  if (!now) throw new Error('Veritabanı saati okunamadı');
  return now;
}
