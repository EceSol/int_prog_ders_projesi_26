'use client';

import { useState } from 'react';
import { Field, type FieldProps } from './ui';

/** Parola kutusu. "Göster" düğmesi olduğu için parolayı iki kez yazdırmaya gerek kalmaz. */
export function PasswordField(props: Omit<FieldProps, 'type' | 'action'>) {
  const [visible, setVisible] = useState(false);
  return (
    <Field
      {...props}
      type={visible ? 'text' : 'password'}
      autoCapitalize="none"
      spellCheck={false}
      action={
        <button
          type="button"
          onClick={() => setVisible(!visible)}
          aria-label={visible ? 'Parolayı gizle' : 'Parolayı göster'}
          className="absolute inset-y-1 right-1 min-w-20 rounded-control px-3 text-[0.9375rem] font-semibold text-action hover:text-action-strong"
        >
          {visible ? 'Gizle' : 'Göster'}
        </button>
      }
    />
  );
}
