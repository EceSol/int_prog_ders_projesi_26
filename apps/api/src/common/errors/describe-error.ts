import { findPgError } from './pg-error.js';

/**
 * Hatanın loga yazılan hali. Veritabanı hatalarının metni sorgu parametrelerini (parola özeti, e-posta, öğrenci no)
 * içerebilir; onlardan yalnızca kod, kural adı ve çağrı yeri alınır.
 */
export function describeError(error: unknown): Record<string, unknown> {
  if (!(error instanceof Error)) return { type: typeof error };
  const frames = error.stack?.split('\n').filter((line) => /^\s+at /.test(line));
  const pgError = findPgError(error);
  const isQueryError = pgError !== undefined || 'params' in error;
  return {
    type: error.name,
    message: isQueryError ? 'Veritabanı hatası' : error.message,
    ...(pgError && { code: pgError.code, table: pgError.table, constraint: pgError.constraint }),
    stack: frames?.join('\n'),
  };
}
