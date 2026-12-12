import { and, eq, isNull, or } from 'drizzle-orm';
import type { DbOrTx } from '../../db/client.js';
import { rateCards } from '../../db/schema/index.js';

/** Tarifenin ne kadar özel olduğu: kişi+eğitim (3) > kişi (2) > eğitim (1) > rol (0). */
export const rateSpecificity = (card: { userId: string | null; trainingId: string | null }) =>
  (card.userId ? 2 : 0) + (card.trainingId ? 1 : 0);

export interface RateTarget {
  userId: string;
  trainingId: string;
  role: 'instructor' | 'assistant';
}

/**
 * Bu kişi, bu eğitimde, bu rolde hangi tarifeyle ödenir? Yalnızca geçerli (kapanmamış) tarifeler bakılır;
 * hepsi arasında en özel olan kazanır. Kapsam başına tek geçerli tarife vardır (yenisi eklenince eskisi kapanır).
 */
export async function resolveRate(db: DbOrTx, eventId: string, target: RateTarget) {
  const cards = await db
    .select()
    .from(rateCards)
    .where(
      and(
        eq(rateCards.eventId, eventId),
        eq(rateCards.role, target.role),
        isNull(rateCards.retiredAt),
        or(isNull(rateCards.userId), eq(rateCards.userId, target.userId)),
        or(isNull(rateCards.trainingId), eq(rateCards.trainingId, target.trainingId)),
      ),
    );
  return cards.sort((a, b) => rateSpecificity(b) - rateSpecificity(a))[0];
}
