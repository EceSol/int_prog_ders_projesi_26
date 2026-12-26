import { SESSION_SCOPES, TOKEN_PURPOSES, USER_STATUSES } from '@gamejam/shared';
import { sql } from 'drizzle-orm';
import { boolean, check, index, pgTable, text, unique, uuid } from 'drizzle-orm/pg-core';
import { createdAt, oneOf, pk, ts, updatedAt } from './helpers.js';

/** Kişi kaydı. Başvuru sahibi de burada durur; parolası yoktur ve status = 'pending' olur. */
export const users = pgTable(
  'users',
  {
    id: pk(),
    email: text().notNull().unique(),
    emailVerified: boolean().notNull().default(false),
    name: text().notNull(),
    image: text(),
    bio: text(),
    phone: text(),
    status: text({ enum: USER_STATUSES }).notNull().default('pending'),
    isAdmin: boolean().notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    oneOf('users_status_check', t.status, USER_STATUSES),
    check('users_email_lowercase', sql`${t.email} = lower(${t.email})`),
  ],
);

/** Oturum veritabanında durur: satır silinince oturum bir sonraki istekte geçersizdir. */
export const sessions = pgTable(
  'sessions',
  {
    id: pk(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    token: text().notNull().unique(),
    scope: text({ enum: SESSION_SCOPES }).notNull().default('full'),
    expiresAt: ts().notNull(),
    ipAddress: text(),
    userAgent: text(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('sessions_user_idx').on(t.userId), oneOf('sessions_scope_check', t.scope, SESSION_SCOPES)],
);

/** Better Auth'un giriş yöntemi tablosu. Parola özeti (argon2id) burada. */
export const accounts = pgTable(
  'accounts',
  {
    id: pk(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    accountId: text().notNull(),
    providerId: text().notNull(),
    accessToken: text(),
    refreshToken: text(),
    idToken: text(),
    accessTokenExpiresAt: ts(),
    refreshTokenExpiresAt: ts(),
    scope: text(),
    password: text(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique('accounts_provider_account_key').on(t.providerId, t.accountId),
    index('accounts_user_idx').on(t.userId),
  ],
);

export const verifications = pgTable(
  'verifications',
  {
    id: pk(),
    identifier: text().notNull(),
    value: text().notNull(),
    expiresAt: ts().notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('verifications_identifier_idx').on(t.identifier)],
);

/**
 * E-postayla giden tek kullanımlık bağlantılar (başvuru girişi, hesap aktivasyonu, parola sıfırlama).
 * Jetonun kendisi değil SHA-256 özeti saklanır: veritabanı sızsa bile bağlantılar kullanılamaz.
 */
export const oneTimeTokens = pgTable(
  'one_time_tokens',
  {
    id: pk(),
    purpose: text({ enum: TOKEN_PURPOSES }).notNull(),
    tokenHash: text().notNull().unique(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    expiresAt: ts().notNull(),
    usedAt: ts(),
    revokedAt: ts(),
    createdAt: createdAt(),
  },
  (t) => [
    index('one_time_tokens_user_purpose_idx').on(t.userId, t.purpose),
    oneOf('one_time_tokens_purpose_check', t.purpose, TOKEN_PURPOSES),
  ],
);

/** Başarısız girişler: farklı IP'lerden aynı hesaba yapılan parola denemelerini de yakalar. */
export const signInFailures = pgTable(
  'sign_in_failures',
  { id: pk(), email: text().notNull(), createdAt: createdAt() },
  (t) => [index('sign_in_failures_email_idx').on(t.email, t.createdAt)],
);
