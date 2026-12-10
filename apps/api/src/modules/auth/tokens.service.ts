import type { TokenPurpose } from '@gamejam/shared';
import { Injectable } from '@nestjs/common';
import { and, eq, gt, isNull, type SQL, sql } from 'drizzle-orm';
import { createHash, randomBytes } from 'node:crypto';
import { AppError } from '../../common/errors/app-error.js';
import type { DbOrTx, Tx } from '../../db/client.js';
import { oneTimeTokens, users } from '../../db/schema/index.js';

const TTL_MINUTES: Record<TokenPurpose, number> = {
  applicant_sign_in: 30,
  account_activation: 72 * 60,
  password_reset: 30,
};

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

/**
 * E-postayla giden süreli, tek kullanımlık bağlantılar.
 *
 * Yeni bağlantı üretmek eskisini hemen iptal etmez: e-posta gitmezse kişinin elindeki bağlantı çalışmaya
 * devam eder. Eskiler, yenisi e-posta sunucusuna ulaşınca (supersedeOlder) ya da biri kullanılınca iptal olur.
 */
@Injectable()
export class TokensService {
  /** Jetonun kendisi yalnızca burada döner; veritabanında özeti durur. */
  async issue(db: DbOrTx, userId: string, purpose: TokenPurpose): Promise<{ id: string; token: string }> {
    const token = randomBytes(32).toString('base64url');
    const [row] = await db
      .insert(oneTimeTokens)
      .values({
        userId,
        purpose,
        tokenHash: hashToken(token),
        createdAt: sql`clock_timestamp()`,
        expiresAt: sql`clock_timestamp() + make_interval(mins => ${TTL_MINUTES[purpose]})`,
      })
      .returning({ id: oneTimeTokens.id });
    return { id: row!.id, token };
  }

  /** Bu jeton kişiye ulaştı: aynı amaçla daha önce verilenler iptal olur. */
  async supersedeOlder(tx: Tx, id: string) {
    const [current] = await tx.select().from(oneTimeTokens).where(eq(oneTimeTokens.id, id));
    if (!current) return;
    await this.lockOwner(tx, current.userId);
    // İki gönderim aynı anda bitse de sıralama kesindir: en yeni jeton hep geçerli kalır.
    const isOlder = sql`(${oneTimeTokens.createdAt}, ${oneTimeTokens.id}) < (
      select newer.created_at, newer.id from ${oneTimeTokens} as newer where newer.id = ${id})`;
    await this.revokeUsable(tx, current.userId, current.purpose, isOlder);
  }

  /** Hiç gönderilemeyen jetonu iptal eder. */
  async revoke(db: DbOrTx, id: string) {
    await db
      .update(oneTimeTokens)
      .set({ revokedAt: sql`clock_timestamp()` })
      .where(and(eq(oneTimeTokens.id, id), this.isUsable()));
  }

  /**
   * Jetonu tek sorguda "kullanıldı" yapar ve aynı amaçla verilmiş ötekileri iptal eder.
   * Aynı bağlantı aynı anda iki kez gönderilirse yalnızca biri satır bulur, öteki reddedilir.
   */
  async consume(tx: Tx, token: string, purpose: TokenPurpose): Promise<{ userId: string }> {
    const isThisToken = and(
      eq(oneTimeTokens.tokenHash, hashToken(token)),
      eq(oneTimeTokens.purpose, purpose),
      this.isUsable(),
    );
    const [found] = await tx.select({ userId: oneTimeTokens.userId }).from(oneTimeTokens).where(isThisToken);
    if (found) await this.lockOwner(tx, found.userId);
    const [row] = await tx
      .update(oneTimeTokens)
      .set({ usedAt: sql`clock_timestamp()` })
      .where(isThisToken)
      .returning({ userId: oneTimeTokens.userId });
    if (!row) {
      throw new AppError('TOKEN_INVALID', 'Bu bağlantı geçersiz, süresi dolmuş ya da daha önce kullanılmış.');
    }
    await this.revokeUsable(tx, row.userId, purpose);
    return row;
  }

  /** Aynı kişinin jetonlarına dokunan işler sıraya girer; birbirini kilitleyip çökmezler. */
  private async lockOwner(tx: Tx, userId: string) {
    await tx.select({ id: users.id }).from(users).where(eq(users.id, userId)).for('update');
  }

  private async revokeUsable(tx: Tx, userId: string, purpose: TokenPurpose, extra?: SQL) {
    await tx
      .update(oneTimeTokens)
      .set({ revokedAt: sql`clock_timestamp()` })
      .where(
        and(eq(oneTimeTokens.userId, userId), eq(oneTimeTokens.purpose, purpose), this.isUsable(), extra),
      );
  }

  private isUsable() {
    return and(
      isNull(oneTimeTokens.usedAt),
      isNull(oneTimeTokens.revokedAt),
      gt(oneTimeTokens.expiresAt, sql`clock_timestamp()`),
    );
  }
}
