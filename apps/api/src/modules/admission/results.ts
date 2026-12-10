import { and, eq, isNotNull } from 'drizzle-orm';
import type { DbOrTx } from '../../db/client.js';
import { selectionLists } from '../../db/schema/index.js';

/**
 * Seçim sonuçları adaylara açıklandı mı? Aday tarafındaki her yüzey (başvuru durumu, bildirim, e-posta,
 * dışa aktarma) bu tek kontrolü kullanır: açıklanmadan asil/yedek/ret bilgisi hiçbir yerden sızmaz.
 * Bir kez açıklanan sonuç, sonradan liste düzeltilse (yeni sürüm) ya da tarih değiştirilse de gizlenmez.
 */
export async function resultsPublished(db: DbOrTx, eventId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: selectionLists.id })
    .from(selectionLists)
    .where(and(eq(selectionLists.eventId, eventId), isNotNull(selectionLists.publishedAt)))
    .limit(1);
  return Boolean(row);
}
