import type { TokenPurpose } from '@gamejam/shared';
import { Injectable } from '@nestjs/common';
import { and, eq, gt, isNull, sql } from 'drizzle-orm';
import { createHash, randomBytes } from 'node:crypto';
import { AppError } from '../../common/errors/app-error.js';
import type { Tx } from '../../db/client.js';
import { oneTimeTokens } from '../../db/schema/index.js';

const TTL_MINUTES: Record<TokenPurpose, number> = {
  applicant_sign_in: 30,
  account_activation: 72 * 60,
  password_reset: 30,
};

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

/** E-postayla giden süreli, tek kullanımlık bağlantılar. */
@Injectable()
export class TokensService {
  /** Yeni jeton üretir ve aynı amaçla verilmiş eskileri iptal eder. Jetonun kendisi yalnızca burada döner. */
  async issue(tx: Tx, userId: string, purpose: TokenPurpose): Promise<string> {
    await tx
      .update(oneTimeTokens)
      .set({ revokedAt: sql`clock_timestamp()` })
      .where(and(eq(oneTimeTokens.userId, userId), eq(oneTimeTokens.purpose, purpose), this.isUsable()));
    const token = randomBytes(32).toString('base64url');
    await tx.insert(oneTimeTokens).values({
      userId,
      purpose,
      tokenHash: hashToken(token),
      expiresAt: sql`clock_timestamp() + make_interval(mins => ${TTL_MINUTES[purpose]})`,
    });
    return token;
  }

  /**
   * Jetonu tek sorguda "kullanıldı" yapar. Aynı bağlantı aynı anda iki kez gönderilirse
   * UPDATE'lerden yalnızca biri satır bulur, öteki reddedilir.
   */
  async consume(tx: Tx, token: string, purpose: TokenPurpose): Promise<{ userId: string }> {
    const [row] = await tx
      .update(oneTimeTokens)
      .set({ usedAt: sql`clock_timestamp()` })
      .where(
        and(
          eq(oneTimeTokens.tokenHash, hashToken(token)),
          eq(oneTimeTokens.purpose, purpose),
          this.isUsable(),
        ),
      )
      .returning({ userId: oneTimeTokens.userId });
    if (!row) {
      throw new AppError('TOKEN_INVALID', 'Bu bağlantı geçersiz, süresi dolmuş ya da daha önce kullanılmış.');
    }
    return row;
  }

  private isUsable() {
    return and(
      isNull(oneTimeTokens.usedAt),
      isNull(oneTimeTokens.revokedAt),
      gt(oneTimeTokens.expiresAt, sql`clock_timestamp()`),
    );
  }
}
