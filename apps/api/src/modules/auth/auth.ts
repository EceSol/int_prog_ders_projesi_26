import { PASSWORD_MAX, PASSWORD_MIN } from '@gamejam/shared';
import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { APIError, createAuthEndpoint, createAuthMiddleware, getSessionFromCtx } from 'better-auth/api';
import { setSessionCookie } from 'better-auth/cookies';
import { and, count, eq, gt, sql } from 'drizzle-orm';
import { z } from 'zod';
import { AppError } from '../../common/errors/app-error.js';
import type { Env } from '../../config/env.js';
import type { Db } from '../../db/client.js';
import { accounts, sessions, signInFailures, users, verifications } from '../../db/schema/index.js';
import { hashPassword, verifyPassword } from './password.js';
import type { TokensService } from './tokens.service.js';

export const AUTH = Symbol('AUTH');
export type Auth = ReturnType<typeof createAuth>;

export const AUTH_BASE_PATH = '/api/auth';
/** Express'in güvenilir bulduğu istemci IP'sini Better Auth'a taşıyan iç başlık (dışarıdan gelen silinir). */
export const CLIENT_IP_HEADER = 'x-gamejam-client-ip';

/** Better Auth onlarca uç açar; yalnızca kullandıklarımız dışarıya açıktır, kalanı 404 döner. */
export const ALLOWED_AUTH_PATHS = new Set([
  '/sign-in/email',
  '/sign-in/applicant',
  '/sign-out',
  '/get-session',
  '/change-password',
  '/list-sessions',
  '/revoke-session',
  '/revoke-other-sessions',
]);

/** Oturumsuz ya da başvuru oturumuyla da kullanılabilen uçlar. Kalan hepsi tam oturum ister. */
const OPEN_AUTH_PATHS = new Set(['/sign-in/email', '/sign-in/applicant', '/sign-out', '/get-session']);

const FULL_SESSION_SECONDS = 7 * 24 * 60 * 60;
const APPLICANT_SESSION_MS = 2 * 60 * 60 * 1000;
const MAX_FAILURES = 10;
const FAILURE_WINDOW_MINUTES = 15;

interface AuthDeps {
  env: Env;
  db: Db;
  tokens: TokensService;
}

export function createAuth({ env, db, tokens }: AuthDeps) {
  const isHttps = env.APP_URL.startsWith('https://');

  return betterAuth({
    appName: 'Game Jam',
    baseURL: env.APP_URL,
    basePath: AUTH_BASE_PATH,
    secret: env.AUTH_SECRET,
    trustedOrigins: [env.APP_URL],
    telemetry: { enabled: false },
    logger: { disabled: env.NODE_ENV === 'test' },
    database: drizzleAdapter(db, {
      provider: 'pg',
      schema: { user: users, session: sessions, account: accounts, verification: verifications },
    }),
    user: {
      additionalFields: {
        status: { type: 'string', input: false },
        isAdmin: { type: 'boolean', input: false },
      },
    },
    session: {
      expiresIn: FULL_SESSION_SECONDS,
      // Süre her istekte uzamaz: kısa başvuru oturumu da kendiliğinden uzun oturuma dönüşemez.
      disableSessionRefresh: true,
      // Oturum çerezde önbelleğe alınmaz: iptal edilen oturum bir sonraki istekte geçersizdir.
      cookieCache: { enabled: false },
      additionalFields: { scope: { type: 'string', input: false, defaultValue: 'full' } },
    },
    emailAndPassword: {
      enabled: true,
      disableSignUp: true, // Hesap yalnızca davetle ya da kabulle açılır.
      minPasswordLength: PASSWORD_MIN,
      maxPasswordLength: PASSWORD_MAX,
      password: { hash: hashPassword, verify: ({ hash, password }) => verifyPassword(hash, password) },
    },
    rateLimit: {
      enabled: true,
      window: 60,
      max: 100,
      customRules: {
        '/sign-in/email': { window: 60, max: 10 },
        '/sign-in/applicant': { window: 60, max: 10 },
        '/change-password': { window: 60, max: 5 },
      },
    },
    advanced: {
      database: { generateId: 'uuid' },
      // __Host- öneki: tarayıcı çerezi yalnızca Secure, Path=/ ve Domain'siz ise kabul eder.
      useSecureCookies: false,
      cookiePrefix: isHttps ? '__Host-gamejam' : 'gamejam',
      defaultCookieAttributes: { httpOnly: true, sameSite: 'lax', path: '/', secure: isHttps },
      ipAddress: { ipAddressHeaders: [CLIENT_IP_HEADER] },
    },
    databaseHooks: {
      session: {
        create: {
          before: async (session) => {
            const [user] = await db
              .select({ status: users.status })
              .from(users)
              .where(eq(users.id, session.userId));
            const scope = (session as { scope?: string }).scope ?? 'full';
            const allowed =
              user && (scope === 'full' ? user.status === 'active' : user.status !== 'disabled');
            if (!allowed) throw invalidCredentials();
          },
        },
      },
    },
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        // Bu uçlar Nest'in AccessGuard'ından geçmez: başvuru oturumu hesabın öteki oturumlarına dokunamaz.
        if (!OPEN_AUTH_PATHS.has(ctx.path)) {
          const current = await getSessionFromCtx(ctx);
          if (current && (current.session.scope !== 'full' || current.user.status !== 'active')) {
            throw new APIError('FORBIDDEN', { code: 'FORBIDDEN', message: 'Bu işlem için yetkin yok.' });
          }
        }
        if (ctx.path === '/sign-in/email') {
          const email = readEmail(ctx.body);
          if (email && (await countFailures(db, email)) >= MAX_FAILURES) {
            throw new APIError('TOO_MANY_REQUESTS', {
              code: 'RATE_LIMITED',
              message: `Çok fazla hatalı deneme. ${FAILURE_WINDOW_MINUTES} dakika sonra yeniden dene.`,
            });
          }
        }
        // Parola değişince öteki cihazlardaki oturumlar her zaman kapanır; istemci bunu kapatamaz.
        if (ctx.path === '/change-password') {
          return { context: { body: { ...ctx.body, revokeOtherSessions: true } } };
        }
        return;
      }),
      after: createAuthMiddleware(async (ctx) => {
        if (ctx.path !== '/sign-in/email') return;
        const email = readEmail(ctx.body);
        if (!email) return;
        const { returned } = ctx.context;
        if (!(returned instanceof APIError)) {
          const created = ctx.context.newSession;
          if (created && !(await isCredentialCurrent(db, created.user.id, ctx.body.password))) {
            await db.delete(sessions).where(eq(sessions.id, created.session.id));
            // Çerez cevaba çoktan eklendi; kalırsa tarayıcıdaki başka bir geçerli oturumun üzerine yazar.
            ctx.context.responseHeaders?.delete('set-cookie');
            throw invalidCredentials();
          }
          await db.delete(signInFailures).where(eq(signInFailures.email, email));
        } else if (returned.status === 'UNAUTHORIZED') {
          await db.insert(signInFailures).values({ email });
        }
      }),
    },
    plugins: [applicantSignIn(db, tokens)],
  });
}

/**
 * Başvuru sahibinin parolasız girişi. E-postadaki bağlantı (GET) yalnızca onay sayfasını açar;
 * jetonu bu POST ucu tüketir. Böylece bağlantıları önceden açan e-posta tarayıcıları jetonu harcayamaz.
 */
const applicantSignIn = (db: Db, tokens: TokensService) => ({
  id: 'applicant-sign-in',
  endpoints: {
    signInApplicant: createAuthEndpoint(
      '/sign-in/applicant',
      { method: 'POST', body: z.object({ token: z.string().min(20).max(200) }) },
      async (ctx) => {
        const userId = await db
          .transaction(async (tx) => {
            const consumed = await tokens.consume(tx, ctx.body.token, 'applicant_sign_in');
            // Bağlantı o adrese gittiği için e-posta da doğrulanmış olur.
            await tx.update(users).set({ emailVerified: true }).where(eq(users.id, consumed.userId));
            return consumed.userId;
          })
          .catch((error: unknown) => {
            if (error instanceof AppError) {
              throw new APIError('BAD_REQUEST', { code: error.code, message: error.message });
            }
            throw error;
          });
        const user = await ctx.context.internalAdapter.findUserById(userId);
        if (!user) throw invalidCredentials();
        const session = await ctx.context.internalAdapter.createSession(
          userId,
          false,
          { scope: 'applicant', expiresAt: new Date(Date.now() + APPLICANT_SESSION_MS) },
          true,
        );
        await setSessionCookie(ctx, { session, user });
        return ctx.json({ ok: true });
      },
    ),
  },
});

const invalidCredentials = () =>
  new APIError('UNAUTHORIZED', {
    code: 'INVALID_EMAIL_OR_PASSWORD',
    message: 'E-posta ya da parola hatalı.',
  });

/**
 * Giriş sürerken parola değiştiyse ya da hesap pasifleştiyse false döner. Oturum yazıldıktan SONRA çağrılır:
 * kilit, süren parola değişikliğinin bitmesini bekler. Değişiklik bizden sonra başlarsa oturumu o siler.
 */
async function isCredentialCurrent(db: Db, userId: string, password: string): Promise<boolean> {
  const hash = await db.transaction(async (tx) => {
    const [user] = await tx
      .select({ status: users.status })
      .from(users)
      .where(eq(users.id, userId))
      .for('share');
    if (user?.status !== 'active') return undefined;
    const [credential] = await tx
      .select({ hash: accounts.password })
      .from(accounts)
      .where(and(eq(accounts.userId, userId), eq(accounts.providerId, 'credential')));
    return credential?.hash;
  });
  return hash ? verifyPassword(hash, password) : false;
}

function readEmail(body: unknown): string | undefined {
  const parsed = z.object({ email: z.string().max(254) }).safeParse(body);
  return parsed.success ? parsed.data.email.trim().toLowerCase() : undefined;
}

async function countFailures(db: Db, email: string): Promise<number> {
  const [row] = await db
    .select({ total: count() })
    .from(signInFailures)
    .where(
      and(
        eq(signInFailures.email, email),
        gt(signInFailures.createdAt, sql`now() - make_interval(mins => ${FAILURE_WINDOW_MINUTES})`),
      ),
    );
  return row?.total ?? 0;
}
