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

/** Formdaki adlı kutuların adları. */
function fieldNames(form: HTMLFormElement) {
  return new Set([...form.elements].flatMap((el) => ('name' in el && el.name ? [String(el.name)] : [])));
}

/**
 * Hata yolunu formdaki bir kutunun adına çevirir. Önce yolun tamamı denenir ("application.startsAt");
 * bulunamazsa sondan kısaltılır: "allowedEmailDomains.0" tek kutudaki (metin alanı) listenin bir öğesidir,
 * hata o kutuya yazılır. Hiçbir kutuyla eşleşmezse undefined: hata formun üstünde gösterilir.
 */
export function nearestFieldName(path: string, names: ReadonlySet<string>) {
  const parts = path.split('.');
  for (let length = parts.length; length > 0; length--) {
    const candidate = parts.slice(0, length).join('.');
    if (names.has(candidate)) return candidate;
  }
  return undefined;
}

/**
 * Formun değerleri. Tarih kutusu (datetime-local) saniyeyi ve milisaniyeyi göstermez; kullanıcı kutuya
 * dokunmadıysa kutudaki kısaltılmış değer yerine API'den gelen özgün zaman gönderilir. Yoksa bir aşamayı
 * düzenlerken öteki zamanlar sessizce kırpılır ve kesinleşmiş başvuru tarihleri "değişti" sayılırdı.
 */
function readValues(form: HTMLFormElement) {
  const values: Record<string, unknown> = Object.fromEntries(new FormData(form));
  for (const element of form.elements) {
    if (
      element instanceof HTMLInputElement &&
      element.type === 'datetime-local' &&
      element.dataset.originalIso &&
      element.name in values &&
      element.value === element.defaultValue
    ) {
      values[element.name] = element.dataset.originalIso;
    }
  }
  return values;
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
      ...(options.read ? options.read(form) : readValues(form)),
      ...options.extra,
    });
    if (!parsed.success) {
      const names = fieldNames(form);
      const fields: Record<string, string> = {};
      let general: ApiFailure | undefined;
      for (const issue of parsed.error.issues) {
        // İç içe alanların adı "aşama.alan" biçimindedir (tam yol kutuyla eşleşir); tek kutudaki listenin
        // öğesi ("alanlar.0") en yakın adlı kutuya yazılır; kutusu olmayan hata formun üstünde görünür.
        const name = nearestFieldName(issue.path.join('.'), names);
        if (name) fields[name] ??= issue.message;
        else general ??= { code: 'VALIDATION_FAILED', message: issue.message, fields: {} };
      }
      fail(fields, general);
      return;
    }

    setState({ pending: true, fields: {} });
    const result = await options.send(parsed.data);
    if (!result.ok) {
      const names = fieldNames(form);
      const fields: Record<string, string> = {};
      let unplaced: string | undefined;
      for (const [path, message] of Object.entries(result.error.fields)) {
        // API de listenin öğesi için "alanlar.0" diyebilir: aynı en yakın kutu kuralı.
        const name = nearestFieldName(path, names);
        if (name) fields[name] ??= message;
        else unplaced ??= message;
      }
      // Hata formda bulunmayan bir alana aitse kutuya yazılamaz; formun üstünde gösterilir.
      fail(
        fields,
        unplaced
          ? { ...result.error, message: unplaced }
          : Object.keys(fields).length === 0
            ? result.error
            : undefined,
      );
      return;
    }
    setState({ pending: options.onSuccess?.(result.data) === true, fields: {} });
  }

  return { ...state, onSubmit };
}
