import { type CanActivate, type ExecutionContext, Inject, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { ENV, type Env } from '../../config/env.js';
import { AppError } from '../errors/app-error.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export const isTrustedRequest = (request: Request, appUrl: string) =>
  SAFE_METHODS.has(request.method) || request.headers.origin === appUrl;

/**
 * CSRF koruması: durum değiştiren istek yalnızca kendi sitemizden gelebilir.
 * Tarayıcı Origin başlığını kendisi koyar, başka site bunu taklit edemez.
 * Çerezin SameSite=Lax olması ilk engel, bu ikinci engeldir.
 */
@Injectable()
export class OriginGuard implements CanActivate {
  constructor(@Inject(ENV) private readonly env: Env) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();
    if (isTrustedRequest(request, this.env.APP_URL)) return true;
    throw new AppError('ORIGIN_REJECTED', 'İstek bu siteden gelmiyor.');
  }
}
