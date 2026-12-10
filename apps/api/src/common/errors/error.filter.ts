import type { ApiErrorBody, ErrorCode } from '@gamejam/shared';
import { type ArgumentsHost, Catch, type ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import type { Request, Response } from 'express';
import { ZodValidationException } from 'nestjs-zod';
import { ZodError } from 'zod';
import { AppError } from './app-error.js';
import { findPgError } from './pg-error.js';

const HTTP_CODES: Record<number, [ErrorCode, string]> = {
  400: ['VALIDATION_FAILED', 'İstek anlaşılamadı.'],
  401: ['UNAUTHENTICATED', 'Önce giriş yapmalısın.'],
  403: ['FORBIDDEN', 'Bu işlem için yetkin yok.'],
  404: ['NOT_FOUND', 'Aradığın şey bulunamadı.'],
  413: ['PAYLOAD_TOO_LARGE', 'Gönderilen veri çok büyük.'],
  429: ['RATE_LIMITED', 'Çok fazla istek gönderdin, biraz bekleyip yeniden dene.'],
};

/**
 * Bütün hataların tek çıkış noktası. Beklenen hatalar açıklamasıyla, beklenmeyenler yalnızca
 * iz kimliğiyle döner; SQL metni, dosya yolu gibi iç ayrıntılar istemciye gitmez, loga yazılır.
 */
@Catch()
export class ErrorFilter implements ExceptionFilter {
  private readonly logger = new Logger('Hata');

  catch(exception: unknown, host: ArgumentsHost) {
    const http = host.switchToHttp();
    const request = http.getRequest<Request>();
    const response = http.getResponse<Response>();
    const error = this.toAppError(exception, String(request.id));
    if (response.headersSent) {
      response.end();
      return;
    }
    const body: ApiErrorBody = {
      error: {
        code: error.code,
        message: error.message,
        requestId: String(request.id),
        ...(error.fields ? { fields: error.fields } : {}),
      },
    };
    response.status(error.status).json(body);
  }

  private toAppError(exception: unknown, requestId: string): AppError {
    if (exception instanceof AppError) return exception;

    if (exception instanceof ZodValidationException) {
      const zodError = exception.getZodError();
      const fields: Record<string, string[]> = {};
      if (zodError instanceof ZodError) {
        for (const issue of zodError.issues) (fields[issue.path.join('.') || '_'] ??= []).push(issue.message);
      }
      return new AppError('VALIDATION_FAILED', 'Bazı alanları düzeltmen gerekiyor.', fields);
    }

    // Express'in gövde ayrıştırıcısı (bozuk JSON, büyük gövde) HttpException değil status alanlı hata atar.
    const status = exception instanceof HttpException ? exception.getStatus() : bodyParserStatus(exception);
    if (status && status < 500) {
      const [code, message] = HTTP_CODES[status] ?? ['VALIDATION_FAILED', 'İstek işlenemedi.'];
      return new AppError(code, message);
    }

    const pgCode = findPgError(exception)?.code;
    if (pgCode === '23505') return new AppError('CONFLICT', 'Bu kayıt zaten var.');
    if (pgCode === '23001') return new AppError('INVALID_STATE', 'Bu kayıt artık değiştirilemez.');

    this.logger.error({ err: exception, requestId }, 'Beklenmeyen hata');
    return new AppError('INTERNAL', 'Beklenmeyen bir hata oluştu. Sorun sürerse iz kodunu bize ilet.');
  }
}

function bodyParserStatus(exception: unknown): number | undefined {
  if (exception instanceof Error && 'status' in exception && 'type' in exception)
    return Number(exception.status);
  return undefined;
}
