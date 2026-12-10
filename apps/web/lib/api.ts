/** Tarayıcıdan API çağrısı. Hata fırlatmaz: ekran her sonucu açıkça ele almak zorundadır. */

export interface ApiFailure {
  code: string;
  message: string;
  fields: Record<string, string>;
}
export type ApiResult<T> = { ok: true; data: T } | { ok: false; error: ApiFailure };

const UNEXPECTED = 'Bir şeyler ters gitti. Biraz sonra yeniden dene.';

const failure = (code: string, message: string, fields: Record<string, string> = {}) =>
  ({ ok: false, error: { code, message, fields } }) as const;

interface ErrorPayload {
  code?: string;
  message?: string;
  fields?: Record<string, string[]>;
}

export async function api<T = void>(
  path: string,
  options: { method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'; body?: unknown } = {},
): Promise<ApiResult<T>> {
  let response: Response;
  let text: string;
  try {
    response = await fetch(`/api${path}`, {
      method: options.method ?? 'GET',
      ...(options.body === undefined
        ? {}
        : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(options.body) }),
    });
    text = await response.text(); // Bağlantı cevabın ortasında da kopabilir.
  } catch {
    return failure('NETWORK', 'Sunucuya ulaşılamadı. İnternetini kontrol edip yeniden dene.');
  }

  if (response.ok) {
    try {
      return { ok: true, data: (text ? JSON.parse(text) : undefined) as T };
    } catch {
      return failure('INTERNAL', UNEXPECTED);
    }
  }

  const error = readError(text);
  if (response.status === 429) {
    // Giriş kütüphanesinin kendi sınırı kodsuz ve İngilizce döner.
    const message = error.code ? error.message : undefined;
    return failure('RATE_LIMITED', message ?? 'Çok sık denedin. Bir dakika bekleyip yeniden dene.');
  }
  if (error.code === 'INVALID_EMAIL_OR_PASSWORD') return failure(error.code, 'E-posta ya da parola hatalı.');
  if (!error.code || !error.message || response.status >= 500) {
    return failure('INTERNAL', UNEXPECTED);
  }
  const fields = Object.entries(error.fields ?? {}).map(([name, messages]) => [name, messages[0] ?? '']);
  return failure(error.code, error.message, Object.fromEntries(fields));
}

/** İş uçları { error: {...} }, giriş uçları düz { code, message } döndürür. */
function readError(text: string): ErrorPayload {
  try {
    const payload = JSON.parse(text) as ErrorPayload & { error?: ErrorPayload };
    return payload.error ?? payload;
  } catch {
    return {};
  }
}
