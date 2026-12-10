import { type ComponentProps, type ReactNode, useId } from 'react';

const BUTTON = {
  primary: 'bg-action text-on-action hover:bg-action-strong',
  quiet: 'border border-field text-ink hover:border-action hover:text-action-strong',
};

const buttonClass = (variant: keyof typeof BUTTON) =>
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

export function Field({ name, label, hint, error, action, className = '', ...props }: FieldProps) {
  const id = useId();
  const describedBy = [hint && `${id}-ipucu`, error && `${id}-hata`].filter(Boolean).join(' ');
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className="font-semibold">
        {label}
      </label>
      <div className="relative">
        <input
          {...props}
          id={id}
          name={name}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy || undefined}
          className={`min-h-12 w-full rounded-control border border-field bg-surface px-3.5 text-ink transition-colors duration-200 ease-calm hover:border-action aria-invalid:border-danger ${action ? 'pr-24' : ''} ${className}`}
        />
        {action}
      </div>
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
