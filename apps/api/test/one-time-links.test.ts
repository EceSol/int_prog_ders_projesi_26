import type { TokenPurpose } from '@gamejam/shared';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  accounts,
  auditLogs,
  emailDeliveries,
  oneTimeTokens,
  sessions,
  users,
} from '../src/db/schema/index.js';
import { hashPassword } from '../src/modules/auth/password.js';
import { TokensService } from '../src/modules/auth/tokens.service.js';
import { createTestApp, PASSWORD, type TestApp, waitForBlockedQueries } from './support/app.js';

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());

const NEW_PASSWORD = 'yepyeni-uzun-parola';
/** E-postası kişiye ulaşmış bir bağlantı. */
const issue = (userId: string, purpose: TokenPurpose) =>
  t.db.transaction(async (tx) => {
    const tokens = t.app.get(TokensService);
    const { id, token } = await tokens.issue(tx, userId, purpose);
    await tokens.supersedeOlder(tx, id);
    return token;
  });
const activate = (token: string) =>
  t.client().post('/api/account/activate', { token, password: NEW_PASSWORD });

describe('kabul testi 05: geçici kimlik bilgisi yeniden kullanılamaz', () => {
  it('aktivasyon bağlantısı hesabı açar ve ikinci kez çalışmaz', async () => {
    const user = await t.createUser({ status: 'pending' });
    const token = await issue(user.id, 'account_activation');
    expect((await activate(token)).status).toBe(204);

    const second = await activate(token);
    expect(second.status).toBe(400);
    expect(second.body.error.code).toBe('TOKEN_INVALID');

    const signIn = await t
      .client()
      .post('/api/auth/sign-in/email', { email: user.email, password: NEW_PASSWORD });
    expect(signIn.status).toBe(200);
    const logs = await t.db.select().from(auditLogs).where(eq(auditLogs.entityId, user.id));
    expect(logs.map((log) => log.action)).toEqual(['user.activated']);
  });

  it('aynı bağlantı aynı anda 8 kez gönderilse de yalnızca biri geçer', async () => {
    const user = await t.createUser({ status: 'pending' });
    const token = await issue(user.id, 'account_activation');
    const responses = await Promise.all(Array.from({ length: 8 }, () => activate(token)));
    const statuses = responses.map((response) => response.status);
    expect(statuses.filter((status) => status === 204)).toHaveLength(1);
    expect(statuses.filter((status) => status === 400)).toHaveLength(7);
  });

  it('süresi dolan, yenisiyle değişen ve başka amaçla verilen bağlantı reddedilir', async () => {
    const user = await t.createUser({ status: 'pending' });
    const replaced = await issue(user.id, 'account_activation');
    const expired = await issue(user.id, 'account_activation');
    await t.db
      .update(oneTimeTokens)
      .set({ expiresAt: sql`now() - interval '1 second'` })
      .where(eq(oneTimeTokens.userId, user.id));
    const wrongPurpose = await issue(user.id, 'applicant_sign_in');
    for (const token of [replaced, expired, wrongPurpose]) expect((await activate(token)).status).toBe(400);
  });

  it('yenisi verilince süresi dolmamış eski bağlantı da geçersiz olur', async () => {
    const user = await t.createUser({ status: 'pending' });
    const first = await issue(user.id, 'account_activation');
    const second = await issue(user.id, 'account_activation');
    expect((await activate(first)).status).toBe(400);
    expect((await activate(second)).status).toBe(204);
  });

  it('biri kullanılınca aynı amaçla verilmiş ötekiler de geçersiz olur', async () => {
    const user = await t.createUser();
    const tokens = t.app.get(TokensService);
    const [first, second] = [
      await tokens.issue(t.db, user.id, 'password_reset'),
      await tokens.issue(t.db, user.id, 'password_reset'),
    ];
    const reset = (token: string) =>
      t.client().post('/api/account/password-reset/confirm', { token, password: NEW_PASSWORD });
    expect((await reset(first.token)).status).toBe(204);
    expect((await reset(second.token)).status).toBe(400);
  });

  it('iki gönderim ters sırayla bitse de en yeni bağlantı geçerli kalır', async () => {
    const user = await t.createUser({ status: 'pending' });
    const tokens = t.app.get(TokensService);
    const older = await tokens.issue(t.db, user.id, 'account_activation');
    const newer = await tokens.issue(t.db, user.id, 'account_activation');
    for (const { id } of [newer, older]) await t.db.transaction((tx) => tokens.supersedeOlder(tx, id));
    expect((await activate(older.token)).status).toBe(400);
    expect((await activate(newer.token)).status).toBe(204);
  });

  it('geçersiz parola jetonu harcamaz', async () => {
    const user = await t.createUser({ status: 'pending' });
    const token = await issue(user.id, 'account_activation');
    expect((await t.client().post('/api/account/activate', { token, password: 'kısa' })).status).toBe(400);
    expect((await activate(token)).status).toBe(204);
  });

  it('veritabanında jetonun kendisi değil özeti durur', async () => {
    const user = await t.createUser({ status: 'pending' });
    const token = await issue(user.id, 'account_activation');
    const [row] = await t.db.select().from(oneTimeTokens).where(eq(oneTimeTokens.userId, user.id));
    expect(JSON.stringify(row)).not.toContain(token);
    expect(row?.tokenHash).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('parola yenileme', () => {
  const requestReset = (email: string) => t.client().post('/api/account/password-reset', { email });

  it('hesap olsa da olmasa da aynı cevabı verir, yalnızca etkin hesaba e-posta yazar', async () => {
    const active = await t.createUser();
    const pending = await t.createUser({ status: 'pending' });
    const responses = [
      await requestReset(active.email),
      await requestReset(pending.email),
      await requestReset('hic-yok@ornek.test'),
    ];
    for (const response of responses) expect([response.status, response.body]).toEqual([202, undefined]);
    const mails = await t.db
      .select()
      .from(emailDeliveries)
      .where(eq(emailDeliveries.templateKey, 'password_reset'));
    expect(mails.map((mail) => mail.toEmail)).toEqual([active.email]);
  });

  it('yeni parola eski oturumların hepsini kapatır', async () => {
    const user = await t.createUser();
    const client = await t.signIn(user);
    const token = await issue(user.id, 'password_reset');
    const body = { token, password: NEW_PASSWORD };
    expect((await t.client().post('/api/account/password-reset/confirm', body)).status).toBe(204);
    expect((await client.get('/api/me')).status).toBe(401);
    const old = await t.client().post('/api/auth/sign-in/email', { email: user.email, password: PASSWORD });
    expect(old.status).toBe(401);
  });

  it('parola değişirken eski parolayla süren giriş oturum açamaz', async () => {
    const user = await t.createUser();
    const other = await t.createUser();
    const browser = await t.signIn(other);
    let signIn: Promise<{ status: number }> | undefined;
    await t.db.transaction(async (tx) => {
      // Parola yenilemenin yaptığı gibi önce kişi kilitlenir; giriş, oturumu yazarken bu kilitte bekler.
      await tx.select().from(users).where(eq(users.id, user.id)).for('update');
      signIn = browser.post('/api/auth/sign-in/email', { email: user.email, password: PASSWORD });
      await waitForBlockedQueries(t.db, 1);
      await tx
        .update(accounts)
        .set({ password: await hashPassword(NEW_PASSWORD) })
        .where(eq(accounts.userId, user.id));
      await tx.delete(sessions).where(eq(sessions.userId, user.id));
    });
    expect((await signIn!).status).toBe(401);
    expect(await t.db.select().from(sessions).where(eq(sessions.userId, user.id))).toEqual([]);
    // Aynı tarayıcıda açık olan öteki hesabın çerezi bozulmaz.
    expect((await browser.get('/api/me')).body.email).toBe(other.email);
  });

  it('pasif hesap parola yenileyerek açılamaz', async () => {
    const user = await t.createUser();
    const token = await issue(user.id, 'password_reset');
    await t.db.update(users).set({ status: 'disabled' }).where(eq(users.id, user.id));
    const body = { token, password: NEW_PASSWORD };
    expect((await t.client().post('/api/account/password-reset/confirm', body)).status).toBe(400);
    const [row] = await t.db.select().from(users).where(eq(users.id, user.id));
    expect(row?.status).toBe('disabled');
  });
});

describe('başvuru sahibinin parolasız girişi', () => {
  it('bağlantı yalnızca POST ile tüketilir ve kısa, sınırlı bir oturum açar', async () => {
    const user = await t.createUser({ status: 'pending' });
    const token = await issue(user.id, 'applicant_sign_in');
    const client = t.client();
    expect((await client.get(`/api/auth/sign-in/applicant?token=${token}`)).status).toBe(404);

    expect((await client.post('/api/auth/sign-in/applicant', { token })).status).toBe(200);
    expect((await client.get('/api/me')).body).toMatchObject({ id: user.id, scope: 'applicant', roles: [] });

    const [session] = await t.db.select().from(sessions).where(eq(sessions.userId, user.id));
    expect(session?.scope).toBe('applicant');
    expect(session!.expiresAt.getTime()).toBeLessThanOrEqual(Date.now() + 2 * 60 * 60 * 1000);

    const second = await t.client().post('/api/auth/sign-in/applicant', { token });
    expect([second.status, second.body.code]).toEqual([400, 'TOKEN_INVALID']);
  });

  it('yönetici bile olsa başvuru oturumuyla panel uçlarına giremez', async () => {
    const admin = await t.createUser({ isAdmin: true });
    const event = await t.createEvent();
    await t.grant(admin.id, event.id, 'organizer');
    const client = t.client();
    const token = await issue(admin.id, 'applicant_sign_in');
    await client.post('/api/auth/sign-in/applicant', { token });

    expect((await client.get('/api/me')).body).toMatchObject({
      scope: 'applicant',
      isAdmin: false,
      roles: [],
    });
    expect((await client.get('/api/admin/users')).status).toBe(403);
    expect((await client.get(`/api/events/${event.id}/staff`)).status).toBe(403);
    expect((await client.patch('/api/me', { name: 'Yeni Ad', bio: null })).status).toBe(403);
  });

  it('başvuru oturumu hesabın öteki oturumlarını göremez, kapatamaz; çıkış yapabilir', async () => {
    const user = await t.createUser();
    const full = await t.signIn(user);
    const applicant = t.client();
    const token = await issue(user.id, 'applicant_sign_in');
    await applicant.post('/api/auth/sign-in/applicant', { token });

    expect((await applicant.get('/api/auth/list-sessions')).status).toBe(403);
    expect((await applicant.post('/api/auth/revoke-other-sessions', {})).status).toBe(403);
    expect((await full.get('/api/auth/list-sessions')).status).toBe(200);
    expect((await applicant.post('/api/auth/sign-out', {})).status).toBe(200);
    expect((await full.get('/api/me')).status).toBe(200);
  });
});
