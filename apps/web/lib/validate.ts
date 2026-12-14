import type { z } from 'zod';
import type { ApiResult } from './api';

/**
 * Onay penceresindeki kutular useApiForm'a bağlı değildir; göndermeden önce API'nin kullandığı şemayla
 * kontrol edilir ve ilk hata pencerede gösterilir. Geçerli olan yine API'nin kontrolüdür.
 */
export async function sendValidated<Schema extends z.ZodType, Data>(
  schema: Schema,
  input: unknown,
  send: (data: z.output<Schema>) => Promise<ApiResult<Data>>,
): Promise<ApiResult<Data>> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: {
        code: 'VALIDATION_FAILED',
        message: parsed.error.issues[0]?.message ?? 'Girdiğin bilgileri kontrol et.',
        fields: {},
      },
    };
  }
  return send(parsed.data);
}
