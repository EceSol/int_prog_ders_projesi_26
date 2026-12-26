import type { CreateUserInput, Page, PageQuery, TokenPurpose, UpdateProfileInput } from '@gamejam/shared';
import { Inject, Injectable } from '@nestjs/common';
import { and, asc, count, eq, ilike, or } from 'drizzle-orm';
import { setTimeout as sleep } from 'node:timers/promises';
import type { Actor } from '../../common/access/access.js';
import { AuditService } from '../../common/audit/audit.service.js';
import { AppError, conflict, invalidState, notFound } from '../../common/errors/app-error.js';
import { DB, type Db, type Tx } from '../../db/client.js';
import { accounts, eventRoles, events, users } from '../../db/schema/index.js';
import { hashPassword } from '../auth/password.js';
import { SessionService } from '../auth/session.service.js';
import { TokensService } from '../auth/tokens.service.js';
import { MailService } from '../mail/mail.service.js';

const userColumns = {
  id: users.id,
  email: users.email,
  name: users.name,
  bio: users.bio,
  status: users.status,
  isAdmin: users.isAdmin,
  createdAt: users.createdAt,
};

@Injectable()
export class AccountsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly audit: AuditService,
    private readonly sessions: SessionService,
    private readonly tokens: TokensService,
    private readonly mail: MailService,
  ) {}

  async getMe(actor: Actor) {
    const [user] = await this.db
      .select({ ...userColumns, phone: users.phone })
      .from(users)
      .where(eq(users.id, actor.userId));
    if (!user) throw notFound('Kullanıcı');
    // Başvuru oturumu hesabın rollerini göremez.
    const roles =
      actor.scope === 'full'
        ? await this.db
            .select({
              eventId: events.id,
              eventName: events.name,
              eventSlug: events.slug,
              eventStatus: events.status,
              role: eventRoles.role,
            })
            .from(eventRoles)
            .innerJoin(events, eq(events.id, eventRoles.eventId))
            .where(eq(eventRoles.userId, actor.userId))
            .orderBy(asc(events.year), asc(events.name))
        : [];
    return { ...user, isAdmin: actor.isAdmin, scope: actor.scope, roles };
  }

  async updateProfile(actor: Actor, input: UpdateProfileInput) {
    await this.db.update(users).set(input).where(eq(users.id, actor.userId));
  }

  async listUsers(query: PageQuery & { search?: string }): Promise<Page<unknown>> {
    // % ve _ joker karakterdir; kullanıcının yazdığı metin düz metin olarak aranır.
    const pattern = query.search ? `%${query.search.replace(/[\\%_]/g, '\\$&')}%` : undefined;
    const where = pattern ? or(ilike(users.name, pattern), ilike(users.email, pattern)) : undefined;
    const [items, [total]] = await Promise.all([
      this.db
        .select(userColumns)
        .from(users)
        .where(where)
        .orderBy(asc(users.name), asc(users.id))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
      this.db.select({ value: count() }).from(users).where(where),
    ]);
    return { items, page: query.page, pageSize: query.pageSize, total: total?.value ?? 0 };
  }

  async createUser(actor: Actor, input: CreateUserInput): Promise<{ id: string }> {
    return this.db.transaction(async (tx) => {
      const { user, created } = await this.findOrCreate(tx, input);
      if (!created) throw conflict('Bu e-postayla bir kullanıcı zaten var.');
      await this.audit.record(tx, actor, { action: 'user.created', entityType: 'user', entityId: user.id });
      await this.sendActivation(tx, user);
      return { id: user.id };
    });
  }

  /** Aynı e-posta için aynı anda iki istek gelse de tek kullanıcı oluşur. */
  async findOrCreate(tx: Tx, input: CreateUserInput) {
    const [inserted] = await tx
      .insert(users)
      .values(input)
      .onConflictDoNothing({ target: users.email })
      .returning(userColumns);
    if (inserted) return { user: inserted, created: true };
    const [existing] = await tx.select(userColumns).from(users).where(eq(users.email, input.email));
    if (!existing) throw notFound('Kullanıcı');
    return { user: existing, created: false };
  }

  async resendActivation(actor: Actor, userId: string) {
    await this.db.transaction(async (tx) => {
      const user = await this.lockUser(tx, userId);
      if (user.status !== 'pending') throw invalidState('Bu hesap zaten etkinleştirilmiş ya da pasif.');
      await this.sendActivation(tx, user);
      await this.audit.record(tx, actor, {
        action: 'user.activation_resent',
        entityType: 'user',
        entityId: userId,
      });
    });
  }

  /** Dakikada en çok bir aktivasyon e-postası: düğmeye art arda basmak posta kutusunu doldurmaz. */
  async sendActivation(tx: Tx, user: { id: string; email: string }) {
    await this.mail.enqueue(tx, {
      dedupeKey: `account_activation:${user.id}:${minuteBucket(1)}`,
      template: 'account_activation',
      to: { userId: user.id, email: user.email },
    });
  }

  /**
   * Son organizatör de pasifleştirilebilir: ele geçirilmiş bir hesabı kapatmak beklemez.
   * Etkinlik sahipsiz kalmaz, sistem yöneticisi yeni organizatör atar.
   */
  async setActive(actor: Actor, userId: string, active: boolean, reason: string) {
    if (userId === actor.userId) throw invalidState('Kendi hesabını pasifleştiremezsin.');
    await this.db.transaction(async (tx) => {
      const user = await this.lockUser(tx, userId);
      if ((user.status !== 'disabled') === active) return;
      await tx
        .update(users)
        .set({ status: active ? await this.statusWhenEnabled(tx, userId) : 'disabled' })
        .where(eq(users.id, userId));
      if (!active) await this.sessions.revokeAll(tx, userId);
      await this.audit.record(tx, actor, {
        action: active ? 'user.enabled' : 'user.disabled',
        entityType: 'user',
        entityId: userId,
        reason,
      });
    });
  }

  /** Aktivasyon bağlantısı: ilk parola belirlenir, hesap etkinleşir. */
  async activate(token: string, password: string, requestId: string) {
    await this.setPasswordWithToken(token, password, 'account_activation', 'pending', requestId);
  }

  async resetPassword(token: string, password: string, requestId: string) {
    await this.setPasswordWithToken(token, password, 'password_reset', 'active', requestId);
  }

  /**
   * Hesap olsa da olmasa da aynı cevap, yaklaşık aynı sürede döner:
   * dışarıdan kimin hesabı olduğu anlaşılmaz.
   */
  async requestPasswordReset(email: string) {
    await Promise.all([this.enqueuePasswordReset(email), sleep(250)]);
  }

  private async enqueuePasswordReset(email: string) {
    await this.db.transaction(async (tx) => {
      const [user] = await tx
        .select(userColumns)
        .from(users)
        .where(and(eq(users.email, email), eq(users.status, 'active')));
      if (!user) return;
      await this.mail.enqueue(tx, {
        dedupeKey: `password_reset:${user.id}:${minuteBucket(2)}`,
        template: 'password_reset',
        to: { userId: user.id, email: user.email },
      });
    });
  }

  /** Jetonun tüketilmesi, parola ve oturumların kapatılması tek transaction: ya hepsi olur ya hiçbiri. */
  private async setPasswordWithToken(
    token: string,
    password: string,
    purpose: TokenPurpose,
    expectedStatus: 'pending' | 'active',
    requestId: string,
  ) {
    const passwordHash = await hashPassword(password);
    await this.db.transaction(async (tx) => {
      const { userId } = await this.tokens.consume(tx, token, purpose);
      const user = await this.lockUser(tx, userId);
      if (user.status !== expectedStatus) {
        throw new AppError('TOKEN_INVALID', 'Bu bağlantı artık geçerli değil.');
      }
      await tx
        .insert(accounts)
        .values({ userId, accountId: userId, providerId: 'credential', password: passwordHash })
        .onConflictDoUpdate({
          target: [accounts.providerId, accounts.accountId],
          set: { password: passwordHash },
        });
      await tx.update(users).set({ status: 'active', emailVerified: true }).where(eq(users.id, userId));
      await this.sessions.revokeAll(tx, userId);
      await this.audit.record(
        tx,
        { userId, requestId },
        {
          action: purpose === 'password_reset' ? 'user.password_reset' : 'user.activated',
          entityType: 'user',
          entityId: userId,
        },
      );
    });
  }

  private async lockUser(tx: Tx, userId: string) {
    const [user] = await tx.select(userColumns).from(users).where(eq(users.id, userId)).for('update');
    if (!user) throw notFound('Kullanıcı');
    return user;
  }

  private async statusWhenEnabled(tx: Tx, userId: string) {
    const [credential] = await tx
      .select({ id: accounts.id })
      .from(accounts)
      .where(and(eq(accounts.userId, userId), eq(accounts.providerId, 'credential')));
    return credential ? 'active' : 'pending';
  }
}

const minuteBucket = (minutes: number) => Math.floor(Date.now() / (minutes * 60_000));
