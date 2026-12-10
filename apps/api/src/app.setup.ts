import type { NestExpressApplication } from '@nestjs/platform-express';
import { toNodeHandler } from 'better-auth/node';
import { json, type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';
import { Logger } from 'nestjs-pino';
import { isTrustedRequest } from './common/access/origin.guard.js';
import { ENV, type Env } from './config/env.js';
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
  // Önümüzde tek bir proxy (Caddy) var; istemci IP'si yalnızca onun eklediği değerden okunur.
  app.set('trust proxy', 1);
  app.use(helmet());
  app.use((_: Request, response: Response, next: NextFunction) => {
    response.setHeader('Cache-Control', 'no-store'); // Kişiye özel cevaplar hiçbir önbelleğe girmez.
    next();
  });

  const env = app.get<Env>(ENV);
  // Better Auth gövdeyi kendisi okur; bu yüzden JSON ayrıştırıcıdan önce bağlanır.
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
