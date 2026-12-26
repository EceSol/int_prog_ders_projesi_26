import { and, eq } from 'drizzle-orm';
import { notFound } from '../../common/errors/app-error.js';
import type { Tx } from '../../db/client.js';
import { gameVersions, games, juryEvaluations } from '../../db/schema/index.js';
import { lockEventForWrite } from '../events/event-lock.js';

/**
 * Bir değerlendirmeyi değiştirmeden önce kilit zinciri: etkinlik → oyun → değerlendirme. Etkinlik kilidi
 * FOR NO KEY UPDATE'tir (FOR UPDATE değil); oyun satırı paylaşımlı kilitlenir, böylece değerlendirme sürerken
 * oyunun kesin sürümü değişemez. Kilit sırası her yerde aynı olduğu için iki işlem birbirini kilitlemez.
 *
 * Kayıt, kilit sırasını bilmek için (hangi oyun?) önce kilitsiz okunur; kilitler alındıktan sonra yeniden okunur
 * ve karar bu son okumaya göre verilir. `jurorId` verilirse yalnızca o kişinin değerlendirmesi bulunur: başkasının
 * değerlendirmesi "yok" gibi davranır (kimlik tahmin edilerek varlığı da öğrenilemez).
 */
export async function lockEvaluation(tx: Tx, eventId: string, evaluationId: string, jurorId?: string) {
  const [ref] = await tx
    .select({ gameId: gameVersions.gameId, jurorId: juryEvaluations.jurorId })
    .from(juryEvaluations)
    .innerJoin(
      gameVersions,
      and(
        eq(gameVersions.id, juryEvaluations.gameVersionId),
        eq(gameVersions.eventId, juryEvaluations.eventId),
      ),
    )
    .where(and(eq(juryEvaluations.id, evaluationId), eq(juryEvaluations.eventId, eventId)));
  if (!ref || (jurorId !== undefined && ref.jurorId !== jurorId)) throw notFound('Değerlendirme');

  await lockEventForWrite(tx, eventId);
  const [game] = await tx
    .select()
    .from(games)
    .where(and(eq(games.id, ref.gameId), eq(games.eventId, eventId)))
    .for('share');
  const [evaluation] = await tx
    .select()
    .from(juryEvaluations)
    .where(and(eq(juryEvaluations.id, evaluationId), eq(juryEvaluations.eventId, eventId)))
    .for('update');
  if (!game || !evaluation || (jurorId !== undefined && evaluation.jurorId !== jurorId)) {
    throw notFound('Değerlendirme');
  }
  return { game, evaluation };
}
