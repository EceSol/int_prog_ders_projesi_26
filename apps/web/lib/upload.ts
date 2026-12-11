import type { ApiResult } from './api';

const UNEXPECTED = 'Dosya yüklenemedi. Biraz sonra yeniden dene.';

/**
 * Tek dosyayı multipart olarak yükler ve ilerlemeyi bildirir (fetch yükleme ilerlemesini veremez).
 * Hata fırlatmaz: sonuç api() ile aynı biçimde döner.
 */
export function uploadFile<T>(
  path: string,
  file: File,
  onProgress?: (percent: number) => void,
): Promise<ApiResult<T>> {
  return new Promise((resolve) => {
    const request = new XMLHttpRequest();
    const fail = (code: string, message: string, fields: Record<string, string> = {}) =>
      resolve({ ok: false, error: { code, message, fields } });

    request.open('POST', `/api${path}`);
    request.timeout = 5 * 60_000;
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress?.(Math.round((event.loaded / event.total) * 100));
    };
    request.onerror = () => fail('NETWORK', 'Sunucuya ulaşılamadı. İnternetini kontrol edip yeniden dene.');
    request.ontimeout = () =>
      fail('TIMEOUT', 'Yükleme çok uzun sürdü. Bağlantını kontrol edip yeniden dene.');
    request.onload = () => {
      if (request.status === 413) {
        // Sınır önce ters vekilde (Nginx) de aşılabilir; o zaman gövde JSON değildir.
        fail('PAYLOAD_TOO_LARGE', readMessage(request.responseText) ?? 'Dosya çok büyük.');
        return;
      }
      let body: unknown;
      try {
        body = request.responseText ? JSON.parse(request.responseText) : undefined;
      } catch {
        fail('INTERNAL', UNEXPECTED);
        return;
      }
      if (request.status >= 200 && request.status < 300) {
        resolve({ ok: true, data: body as T });
        return;
      }
      const error = (body as { error?: { code?: string; message?: string } } | undefined)?.error;
      if (!error?.code || !error.message || request.status >= 500) {
        fail('INTERNAL', UNEXPECTED);
        return;
      }
      fail(error.code, error.message);
    };

    const form = new FormData();
    form.append('file', file);
    request.send(form);
  });
}

function readMessage(text: string): string | undefined {
  try {
    return (JSON.parse(text) as { error?: { message?: string } }).error?.message;
  } catch {
    return undefined;
  }
}
