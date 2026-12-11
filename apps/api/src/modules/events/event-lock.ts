import { eq } from 'drizzle-orm';
import { invalidState, notFound } from '../../common/errors/app-error.js';
import type { Tx } from '../../db/client.js';
import { events } from '../../db/schema/index.js';

/**
 * Etkinlik satırını kilitler ve güncel halini döndürür. Etkinliği değiştiren bütün işlemler aynı kilitten geçer,
 * böylece aynı etkinlikteki yazmalar sıraya girer ve her biri öncekinin sonucunu görerek doğrulama yapar.
 *
 * Kilit türü FOR NO KEY UPDATE'tir, FOR UPDATE değil: etkinliğe yabancı anahtarla bağlı bir tabloya satır
 * eklemek (başvuru, denetim kaydı...) etkinlik satırında FOR KEY SHARE alır. FOR UPDATE bununla çakışır ve
 * kontenjan gibi satırlarla ters sırada kilitlenip birbirini bekletebilir; NO KEY UPDATE çakışmaz, ama iki
 * etkinlik yazmasını yine birbirine sıralar.
 *
 * Kilit sırası her yerde aynıdır: önce bu satır, sonra etkinliğe bağlı satırlar (aşamalar, ayarlar, tema).
 * Ters sırayla kilit alan yeni bir kod yolu, bu satırı bekleyen biriyle birbirini kilitleyebilir.
 */
export async function lockEvent(tx: Tx, eventId: string) {
  const [event] = await tx.select().from(events).where(eq(events.id, eventId)).for('no key update');
  if (!event) throw notFound('Etkinlik');
  return event;
}

/**
 * Etkinliği kilitler ve arşivlenmediğini kilit altında yeniden denetler. Erişim kapısı (AccessGuard) durumu
 * transaction'dan önce okur; o sırada gelen bir arşivleme yazmadan önce yakalanmazsa arşivdeki etkinlik değişirdi.
 */
export async function lockEventForWrite(tx: Tx, eventId: string) {
  const event = await lockEvent(tx, eventId);
  if (event.status === 'archived') throw invalidState('Arşivlenen etkinlik değiştirilemez.');
  return event;
}
