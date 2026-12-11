'use client';

import { type FormEvent, useState } from 'react';
import { flushSync } from 'react-dom';
import type { z } from 'zod';
import type { ApiFailure, ApiResult } from './api';

interface FormState {
  pending: boolean;
  /** Tek bir alana ait olmayan hata. */
  error?: ApiFailure;
  fields: Record<string, string>;
}

/**
 * Formu API'nin de kullandığı şemayla doğrular, gönderir ve hataları alanlara dağıtır.
 * Tarayıcıdaki kontrol yalnızca kolaylıktır; geçerli olan API'nin kontrolüdür.
 */
export function useApiForm<Schema extends z.ZodType, Data>(options: {
  schema: Schema;
  /** Formda görünmeyen değerler (örn. bağlantıdaki jeton). */
  extra?: Record<string, unknown>;
  /** Formdan okunan değer. Verilmezse kutuların adı ve değeri olduğu gibi alınır (aynı adlı kutular son değerle kalır). */
  read?: (form: HTMLFormElement) => Record<string, unknown>;
  send: (input: z.output<Schema>) => Promise<ApiResult<Data>>;
  /** true dönerse form kilitli kalır (başka sayfaya geçiliyor). */
  onSuccess?: (data: Data) => boolean | void;
}) {
  const [state, setState] = useState<FormState>({ pending: false, fields: {} });

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (state.pending) return;
    const form = event.currentTarget;

    const fail = (fields: Record<string, string>, error?: ApiFailure) => {
      // Hata yazısı önce sayfaya girer, sonra odak taşınır: ekran okuyucu kutuyla birlikte hatayı da okur.
      flushSync(() => setState({ pending: false, fields, error }));
      const first = [...form.elements].find((el) => 'name' in el && fields[el.name as string]);
      if (first instanceof HTMLElement) first.focus();
    };

    const parsed = options.schema.safeParse({
      ...(options.read ? options.read(form) : Object.fromEntries(new FormData(form))),
      ...options.extra,
    });
    if (!parsed.success) {
      const fields: Record<string, string> = {};
      let general: ApiFailure | undefined;
      for (const issue of parsed.error.issues) {
        // İç içe alanların adı "aşama.alan" biçimindedir; yolun tamamı kutunun adıyla eşleşir.
        const name = issue.path.join('.');
        if (name === '') general ??= { code: 'VALIDATION_FAILED', message: issue.message, fields: {} };
        else fields[name] ??= issue.message;
      }
      fail(fields, general);
      return;
    }

    setState({ pending: true, fields: {} });
    const result = await options.send(parsed.data);
    if (!result.ok) {
      const names = new Set([...form.elements].map((el) => ('name' in el ? String(el.name) : '')));
      const [firstMessage] = Object.values(result.error.fields);
      // Hata, formda bulunmayan bir alana aitse kutuya yazılamaz; formun üstünde gösterilir.
      const visible = Object.keys(result.error.fields).some((name) => names.has(name));
      fail(
        result.error.fields,
        visible ? undefined : firstMessage ? { ...result.error, message: firstMessage } : result.error,
      );
      return;
    }
    setState({ pending: options.onSuccess?.(result.data) === true, fields: {} });
  }

  return { ...state, onSubmit };
}
