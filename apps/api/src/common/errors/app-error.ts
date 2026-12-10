import type { ErrorCode } from '@gamejam/shared';

const STATUS: Record<ErrorCode, number> = {
  VALIDATION_FAILED: 400,
  TOKEN_INVALID: 400,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  ORIGIN_REJECTED: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  INVALID_STATE: 409,
  DEADLINE_PASSED: 409,
  QUOTA_FULL: 409,
  PAYLOAD_TOO_LARGE: 413,
  FILE_REJECTED: 422,
  RATE_LIMITED: 429,
  INTERNAL: 500,
};

/** Kullanıcıya gösterilebilecek, beklenen hata. Mesajı olduğu gibi istemciye gider. */
export class AppError extends Error {
  readonly status: number;

  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly fields?: Record<string, string[]>,
  ) {
    super(message);
    this.name = 'AppError';
    this.status = STATUS[code];
  }
}

export const notFound = (what = 'Kayıt') => new AppError('NOT_FOUND', `${what} bulunamadı.`);
export const forbidden = () => new AppError('FORBIDDEN', 'Bu işlem için yetkin yok.');
export const unauthenticated = () => new AppError('UNAUTHENTICATED', 'Önce giriş yapmalısın.');
export const conflict = (message: string) => new AppError('CONFLICT', message);
export const invalidState = (message: string) => new AppError('INVALID_STATE', message);
