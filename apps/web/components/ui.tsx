import { type ComponentProps, type ReactNode, useId } from 'react';

const BUTTON = {
  primary: 'bg-action text-on-action hover:bg-action-strong',
  quiet: 'border border-field text-ink hover:border-action hover:text-action-strong',
  danger: 'bg-danger text-surface hover:opacity-90',
};

export const buttonClass = (variant: keyof typeof BUTTON) =>
  `inline-flex min-h-11 items-center justify-center rounded-control px-5 font-semibold transition-colors duration-200 ease-calm disabled:cursor-progress disabled:opacity-65 ${BUTTON[variant]}`;

interface ButtonProps extends ComponentProps<'button'> {
  variant?: keyof typeof BUTTON;
  pending?: boolean;
  /** İstek sürerken düğmede yazan metin. */
  pendingLabel?: string;
}

export function Button({
  variant = 'primary',
  pending = false,
  pendingLabel,
  className = '',
  children,
  ...props
}: ButtonProps) {
  return (
    <button
      {...props}
      disabled={pending || props.disabled}
      aria-busy={pending || undefined}
      className={`${buttonClass(variant)} ${className}`}
    >
      {pending ? (pendingLabel ?? children) : children}
    </button>
  );
}

export interface FieldProps extends Omit<ComponentProps<'input'>, 'id'> {
  name: string;
  label: string;
  hint?: string;
  error?: string;
  /** Kutunun sağına yerleşen düğme. */
  action?: ReactNode;
}

const control =
  'w-full rounded-control border border-field bg-surface px-3.5 text-ink transition-colors duration-200 ease-calm hover:border-action aria-invalid:border-danger';

/** Etiket, ipucu ve hata metni: bütün form kutuları aynı iskeleti kullanır. */
function FieldFrame({
  id,
  label,
  hint,
  error,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  error?: string;
  children: ReactNode;
}) {
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className="font-semibold">
        {label}
      </label>
      {children}
      {hint && (
        <p id={`${id}-ipucu`} className="text-[0.9375rem] text-ink-soft">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-hata`} role="alert" className="text-[0.9375rem] font-medium text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

/** Çağıranın verdiği açıklama kimlikleri korunur, ipucu ve hata onlara eklenir. */
const describedBy = (id: string, hint?: string, error?: string, own?: string) =>
  [own, hint && `${id}-ipucu`, error && `${id}-hata`].filter(Boolean).join(' ') || undefined;

export function Field({ name, label, hint, error, action, className = '', ...props }: FieldProps) {
  const id = useId();
  return (
    <FieldFrame id={id} label={label} hint={hint} error={error}>
      <div className="relative">
        <input
          {...props}
          id={id}
          name={name}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy(id, hint, error, props['aria-describedby'])}
          className={`min-h-12 ${control} ${action ? 'pr-24' : ''} ${className}`}
        />
        {action}
      </div>
    </FieldFrame>
  );
}

interface TextAreaProps extends Omit<ComponentProps<'textarea'>, 'id'> {
  name: string;
  label: string;
  hint?: string;
  error?: string;
}

export function TextArea({ name, label, hint, error, className = '', rows = 4, ...props }: TextAreaProps) {
  const id = useId();
  return (
    <FieldFrame id={id} label={label} hint={hint} error={error}>
      <textarea
        {...props}
        id={id}
        name={name}
        rows={rows}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(id, hint, error, props['aria-describedby'])}
        className={`${control} py-2.5 ${className}`}
      />
    </FieldFrame>
  );
}

interface SelectProps extends Omit<ComponentProps<'select'>, 'id'> {
  name: string;
  label: string;
  hint?: string;
  error?: string;
  options: readonly { value: string; label: string }[];
  /** Seçim yapılmamış hali; verilirse listenin başına boş değerle eklenir. */
  placeholder?: string;
}

export function Select({
  name,
  label,
  hint,
  error,
  options,
  placeholder,
  className = '',
  ...props
}: SelectProps) {
  const id = useId();
  return (
    <FieldFrame id={id} label={label} hint={hint} error={error}>
      <select
        {...props}
        id={id}
        name={name}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(id, hint, error, props['aria-describedby'])}
        className={`min-h-12 ${control} ${className}`}
      >
        {placeholder !== undefined && <option value="">{placeholder}</option>}
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </FieldFrame>
  );
}

interface CheckboxProps extends Omit<ComponentProps<'input'>, 'id' | 'type'> {
  name: string;
  label: ReactNode;
  hint?: string;
  error?: string;
}

/** Kutu solda, etiket sağda; tıklanabilir alan etiketin tamamıdır. */
export function Checkbox({ name, label, hint, error, ...props }: CheckboxProps) {
  const id = useId();
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className="flex min-h-11 items-start gap-3">
        <input
          {...props}
          id={id}
          name={name}
          type="checkbox"
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy(id, hint, error, props['aria-describedby'])}
          className="mt-1 size-5 shrink-0"
        />
        <span>{label}</span>
      </label>
      {hint && (
        <p id={`${id}-ipucu`} className="pl-8 text-[0.9375rem] text-ink-soft">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-hata`} role="alert" className="pl-8 text-[0.9375rem] font-medium text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

/** Liste boşken ne olduğunu ve varsa sıradaki adımı söyler. */
export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="rounded-control border border-dashed border-line px-5 py-8">
      <p className="font-semibold">{title}</p>
      {children && <div className="mt-1 max-w-prose text-ink-soft">{children}</div>}
    </div>
  );
}

const NOTICE = { danger: 'bg-danger-ground text-danger', success: 'bg-success-ground text-ink' };

/** Formun bütününe ait sonuç. Sonradan eklendiğinde ekran okuyucu da duyurur. */
export function Notice({ tone, children }: { tone: keyof typeof NOTICE; children: ReactNode }) {
  return (
    <div
      role={tone === 'danger' ? 'alert' : 'status'}
      className={`rounded-control px-4 py-3 ${NOTICE[tone]}`}
    >
      {children}
    </div>
  );
}

export const textLink =
  'font-semibold text-action underline decoration-1 underline-offset-4 transition-colors duration-200 ease-calm hover:text-action-strong hover:decoration-2';
