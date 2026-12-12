import type { ReactNode } from 'react';
import { toInputValue } from '@/lib/time';
import { Checkbox, Field } from './ui';

/** Ayarlar sayfasının bir bölümü: başlık, kısa açıklama ve kendi formu. Kart içinde kart yok, yalnızca çizgi. */
export function FormSection({
  title,
  description,
  children,
}: {
  title: string;
  description?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="grid max-w-2xl gap-5 border-t border-line py-8 first:border-t-0 first:pt-0">
      <div>
        <h3 className="text-xl font-bold">{title}</h3>
        {description && <p className="mt-1 max-w-prose text-ink-soft">{description}</p>}
      </div>
      {children}
    </section>
  );
}

/** Evet/hayır kutusu. İşaretsizken "false" gider; yoksa PATCH'te eksik alan "değiştirme" anlamına gelirdi. */
export function ToggleField({
  name,
  label,
  hint,
  defaultChecked,
  error,
}: {
  name: string;
  label: string;
  hint?: string;
  defaultChecked: boolean;
  error?: string;
}) {
  return (
    <>
      <input type="hidden" name={name} value="false" />
      <Checkbox
        name={name}
        value="true"
        label={label}
        hint={hint}
        error={error}
        defaultChecked={defaultChecked}
      />
    </>
  );
}

/** Tarih ve saat kutusu. Değer İstanbul saatiyle girilir ve gösterilir; boş bırakılırsa "tarih yok" olur. */
export function DateTimeField({
  name,
  label,
  hint,
  value,
  error,
  readOnly,
}: {
  name: string;
  label: string;
  hint?: string;
  /** API'den gelen ISO zamanı. */
  value: string | null | undefined;
  error?: string;
  /** Salt okunur kutu formla birlikte gider; kilitli (disabled) kutu gitmez ve doğrulamayı bozar. */
  readOnly?: boolean;
}) {
  return (
    <Field
      name={name}
      label={label}
      type="datetime-local"
      defaultValue={toInputValue(value)}
      // Kutu saniyeyi göstermez; kullanıcı dokunmazsa özgün değer gider (bkz. use-api-form: readValues).
      data-original-iso={value ?? undefined}
      hint={hint ?? 'İstanbul saati'}
      error={error}
      readOnly={readOnly}
      className="sm:max-w-72"
    />
  );
}

/** Tam sayı kutusu: boş bırakılırsa 0 sayılmaz, hata verir. */
export function NumberField({
  name,
  label,
  hint,
  value,
  error,
}: {
  name: string;
  label: string;
  hint?: string;
  value: number;
  error?: string;
}) {
  return (
    <Field
      name={name}
      label={label}
      hint={hint}
      error={error}
      inputMode="numeric"
      autoComplete="off"
      defaultValue={String(value)}
      className="sm:max-w-40"
    />
  );
}
