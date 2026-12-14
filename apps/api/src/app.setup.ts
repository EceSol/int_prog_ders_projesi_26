import type { NestExpressApplication } from '@nestjs/platform-express';
import { toNodeHandler } from 'better-auth/node';
import { json, type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';
import { Logger } from 'nestjs-pino';
import { isTrustedRequest } from './common/access/origin.guard.js';
import { ENV, type Env } from './config/env.js';
import { GAME_PLAY_PATH, gameHeadersMiddleware } from './modules/jam/game-headers.js';
import {
  ALLOWED_AUTH_PATHS,
  AUTH,
  AUTH_BASE_PATH,
  type Auth,
  CLIENT_IP_HEADER,
} from './modules/auth/auth.js';

/** main.ts ve testler aynı kurulumu kullanır: testler gerçek ara katmanlardan geçer. */
export function setupApp(app: NestExpressApplication) {
  app.useLogger(app.get(Logger));
  app.enableShutdownHooks();
  app.setGlobalPrefix('api');
  const env = app.get<Env>(ENV);
  // X-Forwarded-For yalnızca bilinen ağdan (ters vekil, Next.js) geliyorsa okunur; dışarıdan gelen taklit edemez.
  app.set('trust proxy', env.TRUST_PROXY);
  app.use(helmet());
  app.use((_: Request, response: Response, next: NextFunction) => {
    response.setHeader('Cache-Control', 'no-store'); // Kişiye özel cevaplar hiçbir önbelleğe girmez.
    next();
  });

  // Oyun yolunun her yanıtı (hata dahil) camlı oda başlıklarını taşır. Güvenlik başlıklarından sonra gelir: oyunun
  // CSP'si (sandbox) helmet'inkinin yerine geçer.
  app.use(GAME_PLAY_PATH, gameHeadersMiddleware);

  // Better Auth gövdeyi sınırsız okur; bu yüzden gövdeyi ondan önce, türü ne olursa olsun, sınırla biz okuruz.
  // Yalnızca JSON kabul edilir: başka sitedeki düz bir HTML formu giriş isteği gönderemez.
  app.use(AUTH_BASE_PATH, json({ limit: '16kb', type: () => true }));
  const handleAuth = toNodeHandler(app.get<Auth>(AUTH));
  app.use(AUTH_BASE_PATH, (request: Request, response: Response, next: NextFunction) => {
    if (!ALLOWED_AUTH_PATHS.has(request.path)) {
      response.status(404).json({ code: 'NOT_FOUND', message: 'Aradığın şey bulunamadı.' });
      return;
    }
    // Guard'lar yalnızca Nest uçlarında çalışır; aynı Origin kuralı burada da uygulanır.
    if (!isTrustedRequest(request, env.APP_URL)) {
      response.status(403).json({ code: 'ORIGIN_REJECTED', message: 'İstek bu siteden gelmiyor.' });
      return;
    }
    request.headers[CLIENT_IP_HEADER] = request.ip;
    handleAuth(request, response).catch(next);
  });
  app.use(json({ limit: '256kb' }));
}
