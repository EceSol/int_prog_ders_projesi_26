import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sessions, users } from '../src/db/schema/index.js';
import { CLIENT_IP_HEADER } from '../src/modules/auth/auth.js';
import { createTestApp, PASSWORD, type TestApp } from './support/app.js';

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());

const signInPath = '/api/auth/sign-in/email';

describe('giriş', () => {
  it('doğru parolayla oturum açar, çıkınca oturum geçersizleşir', async () => {
    const user = await t.createUser();
    const client = await t.signIn(user);
    expect((await client.get('/api/me')).body).toMatchObject({ id: user.id, scope: 'full', isAdmin: false });

    const stolenCookie = client.cookie;
    await client.post('/api/auth/sign-out');
    client.cookie = stolenCookie;
    expect((await client.get('/api/me')).status).toBe(401);
  });

  it('yanlış parola, olmayan hesap, parolasız ve pasif hesap aynı cevabı alır', async () => {
    const active = await t.createUser();
    const pending = await t.createUser({ status: 'pending' });
    const disabled = await t.createUser({ status: 'disabled' });
    const responses = [
      await t.client().post(signInPath, { email: active.email, password: 'yanlis-parola-123' }),
      await t.client().post(signInPath, { email: 'yok@ornek.test', password: PASSWORD }),
      await t.client().post(signInPath, { email: pending.email, password: PASSWORD }),
      await t.client().post(signInPath, { email: disabled.email, password: PASSWORD }),
    ];
    for (const response of responses) {
      expect(response.status).toBe(401);
      expect(response.body.code).toBe('INVALID_EMAIL_OR_PASSWORD');
      expect(response.setCookies).toEqual([]);
    }
  });

  it('farklı IP’lerden aynı hesaba 10 hatalı denemeden sonra doğru parolayı da bekletir', async () => {
    const user = await t.createUser();
    for (let attempt = 0; attempt < 10; attempt++) {
      const response = await t
        .client()
        .post(signInPath, { email: user.email, password: 'yanlis-parola-123' });
      expect(response.status).toBe(401);
    }
    expect((await t.client().post(signInPath, { email: user.email, password: PASSWORD })).status).toBe(429);
  });

  it('aynı IP’den dakikada 10 denemeden sonrasını reddeder', async () => {
    const client = t.client();
    const statuses: number[] = [];
    for (let attempt = 0; attempt < 11; attempt++) {
      statuses.push(
        (await client.post(signInPath, { email: `${attempt}@ornek.test`, password: PASSWORD })).status,
      );
    }
    expect(statuses.slice(0, 10)).toEqual(Array(10).fill(401));
    expect(statuses[10]).toBe(429);
  });

  it('istemcinin uydurduğu iç IP başlığı hız sınırını atlatamaz', async () => {
    const user = await t.createUser();
    const client = t.client();
    client.extraHeaders = { [CLIENT_IP_HEADER]: '203.0.113.9' };
    await client.post(signInPath, { email: user.email, password: PASSWORD });
    const [session] = await t.db.select().from(sessions).where(eq(sessions.userId, user.id));
    expect(session?.ipAddress).toBe(client.ip);
  });

  it('kayıt olma ve kullanılmayan kimlik uçları kapalıdır', async () => {
    for (const path of [
      'sign-up/email',
      'request-password-reset',
      'reset-password',
      'update-user',
      'delete-user',
    ]) {
      expect((await t.client().post(`/api/auth/${path}`)).status, path).toBe(404);
    }
  });
});

describe('oturum iptali', () => {
  it('hesap pasifleştirilince açık oturum bir sonraki istekte düşer', async () => {
    const admin = await t.signIn(await t.createUser({ isAdmin: true }));
    const user = await t.createUser();
    const client = await t.signIn(user);

    const body = { active: false, reason: 'Test için kapatıldı' };
    expect((await admin.patch(`/api/admin/users/${user.id}/active`, body)).status).toBe(204);
    expect((await client.get('/api/me')).status).toBe(401);
    expect(await t.db.select().from(sessions).where(eq(sessions.userId, user.id))).toEqual([]);
  });

  it('oturum satırı kalsa bile pasif hesap kabul edilmez', async () => {
    const user = await t.createUser();
    const client = await t.signIn(user);
    await t.db.update(users).set({ status: 'disabled' }).where(eq(users.id, user.id));
    expect((await client.get('/api/me')).status).toBe(401);
  });

  it('parola değişince öteki cihazlar çıkar; istemci bunu engelleyemez', async () => {
    const user = await t.createUser();
    const phone = await t.signIn(user);
    const laptop = await t.signIn(user);
    const response = await laptop.post('/api/auth/change-password', {
      currentPassword: PASSWORD,
      newPassword: 'yeni-ve-uzun-parola',
      revokeOtherSessions: false,
    });
    expect(response.status).toBe(200);
    expect((await phone.get('/api/me')).status).toBe(401);
    expect((await laptop.get('/api/me')).status).toBe(200);
  });
});

describe('CSRF', () => {
  it('başka siteden gelen ya da Origin’i olmayan yazma isteğini reddeder', async () => {
    const admin = await t.signIn(await t.createUser({ isAdmin: true }));
    for (const origin of ['https://kotu.example', undefined]) {
      admin.origin = origin;
      const response = await admin.post('/api/admin/users', { email: 'csrf@ornek.test', name: 'Kötü Niyet' });
      expect(response.status).toBe(403);
      expect(response.body.error.code).toBe('ORIGIN_REJECTED');
      expect((await admin.post('/api/auth/sign-out')).status).toBe(403);
    }
    expect(await t.db.select().from(users).where(eq(users.email, 'csrf@ornek.test'))).toEqual([]);
  });
});

describe('çerez', () => {
  it('HTTPS’te __Host- önekli, Secure, HttpOnly, SameSite=Lax ve Domain’sizdir', async () => {
    const secure = await createTestApp({ APP_URL: 'https://gamejam.ornek.test' });
    try {
      const user = await secure.createUser();
      const response = await secure.client().post(signInPath, { email: user.email, password: PASSWORD });
      const cookie = response.setCookies.find((value) => value.includes('session_token'))!;
      expect(cookie).toMatch(/^__Host-gamejam\.session_token=/);
      expect(cookie).toMatch(/; Path=\/(;|$)/);
      for (const flag of ['Secure', 'HttpOnly', 'SameSite=Lax']) expect(cookie).toContain(flag);
      expect(cookie).not.toContain('Domain');
    } finally {
      await secure.close();
    }
  });
});
