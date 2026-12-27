import { SwaggerModule } from '@nestjs/swagger';
import { ModulesContainer, Reflector } from '@nestjs/core';
import { sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ACCESS_RULE, type AccessRule } from '../src/common/access/access.js';
import { describeError } from '../src/common/errors/describe-error.js';
import { createTestApp, type TestApp } from './support/app.js';

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());

/** Uygulamadaki bütün uçlar; yeni yazılan uç da kendiliğinden bu testlere girer. */
function listRoutes() {
  const document = SwaggerModule.createDocument(t.app, {
    openapi: '3.0.0',
    info: { title: 'test', version: '0' },
  });
  return Object.entries(document.paths).flatMap(([path, methods]) =>
    Object.entries(methods as Record<string, { operationId: string }>).map(([method, operation]) => ({
      method: method.toUpperCase(),
      path: path.replace(/\{\w+\}/g, () => randomUUID()),
      id: operation.operationId,
    })),
  );
}

function findRule(operationId: string): AccessRule | undefined {
  const [className, methodName] = operationId.split('_') as [string, string];
  for (const module of t.app.get(ModulesContainer).values()) {
    for (const { metatype } of module.controllers.values()) {
      if (typeof metatype !== 'function' || metatype.name !== className) continue;
      const handler = metatype.prototype[methodName];
      return t.app.get(Reflector).getAllAndOverride<AccessRule | undefined>(ACCESS_RULE, [handler, metatype]);
    }
  }
  throw new Error(`Uç bulunamadı: ${operationId}`);
}

const PUBLIC_ROUTES = [
  'AccountsController_activate',
  'AccountsController_requestPasswordReset',
  'AccountsController_resetPassword',
  'AnnouncementsPublicController_list',
  'ApplicantAccessController_openEvents',
  'ApplicantAccessController_requestLink',
  'AwardsPublicController_getPublic',
  'EventSiteController_getPublic',
  'EventSiteController_getPublicTheme',
  'EventsController_listPublic',
  'FilesController_downloadPublic',
  'GamePlayController_file',
  'GamePlayController_index',
  'HealthController_check',
  'PersonalCertificatesController_verify',
  'PublicGamesController_get',
  'PublicGamesController_list',
  'PublicMediaController_archive',
  'PublicMediaController_event',
  'PublicMediaController_photo',
];

describe('bütün uçlar', () => {
  it('kime açık olduğunu bildirir; herkese açık olanlar bilinen listedir', () => {
    const rules = listRoutes().map(({ id }) => ({ id, rule: findRule(id) }));
    expect(rules.length).toBeGreaterThan(10);
    expect(rules.filter(({ rule }) => !rule)).toEqual([]);
    const publicRoutes = rules.filter(({ rule }) => rule?.kind === 'public').map(({ id }) => id);
    expect(publicRoutes.sort()).toEqual(PUBLIC_ROUTES);
  });

  it('oturumsuz istek herkese açık olmayan hiçbir uca giremez', async () => {
    const routes = listRoutes().filter((route) => !PUBLIC_ROUTES.includes(route.id));
    expect(routes.length).toBeGreaterThan(5);
    for (const { method, path, id } of routes) {
      const response = await t.client().request(method, path, method === 'GET' ? undefined : {});
      expect(response.status, id).toBe(401);
    }
  });

  it('rolsüz kullanıcı yönetici ve etkinlik uçlarına giremez', async () => {
    const client = await t.signIn(await t.createUser());
    const routes = listRoutes().filter(({ id }) => ['admin', 'event'].includes(findRule(id)!.kind));
    expect(routes.length).toBeGreaterThan(5);
    for (const { method, path, id } of routes) {
      const response = await client.request(method, path, method === 'GET' ? undefined : {});
      expect(response.status, id).toBe(403);
    }
  });
});

describe('takım ve yaratıcı girdi uçları', () => {
  const rolesOf = (controller: string) =>
    listRoutes()
      .filter(({ id }) => id.startsWith(`${controller}_`))
      .map(({ id }) => ({ id, rule: findRule(id) }));

  it('girdi türlerini ve takımları yalnızca organizatör yönetir', () => {
    for (const controller of ['CreativeInputsController', 'TeamsController']) {
      const routes = rolesOf(controller);
      expect(routes.length, controller).toBeGreaterThanOrEqual(4);
      for (const { id, rule } of routes) {
        expect(rule, id).toMatchObject({ kind: 'event', roles: ['organizer'], allowArchivedWrite: false });
      }
    }
  });

  it('girdi girme ve takım çalışma alanı yalnızca katılımcıya açıktır', () => {
    for (const controller of ['MyCreativeInputsController', 'MyTeamController']) {
      const routes = rolesOf(controller);
      expect(routes.length, controller).toBeGreaterThanOrEqual(2);
      for (const { id, rule } of routes) {
        expect(rule, id).toMatchObject({ kind: 'event', roles: ['participant'], allowArchivedWrite: false });
      }
    }
  });
});

describe('hata cevapları', () => {
  it('yalnızca kod, mesaj ve iz kimliği taşır; önbelleğe girmez', async () => {
    const response = await t.client().get('/api/boyle-bir-yer-yok');
    expect(response.status).toBe(404);
    expect(Object.keys(response.body.error).sort()).toEqual(['code', 'message', 'requestId']);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('x-powered-by')).toBeNull();
  });

  it('büyük gövde okunmadan reddedilir; giriş uçları da buna dahildir', async () => {
    const padding = 'a'.repeat(300_000);
    const paths = ['/api/account/password-reset', '/api/auth/sign-in/email'];
    for (const path of paths) {
      const response = await t.client().post(path, { email: 'a@ornek.test', password: 'x', padding });
      expect([response.status, response.body.error.code], path).toEqual([413, 'PAYLOAD_TOO_LARGE']);
    }
  });

  it('veritabanı hatasının logunda sorgu parametreleri yer almaz', async () => {
    const secret = 'gizli-parola-ozeti';
    const error = await t.db.execute(sql`select ${secret}::uuid`).catch((reason: unknown) => reason);
    expect(String(error)).toContain(secret);
    const described = describeError(error);
    expect(JSON.stringify(described)).not.toContain(secret);
    expect(described).toMatchObject({ message: 'Veritabanı hatası', code: '22P02' });
  });
});
