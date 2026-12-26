'use client';

import { type ReactNode, useState } from 'react';
import type { z } from 'zod';
import { ActionForm } from '@/components/action-form';
import { SaveForm } from '@/components/save-form';
import { buttonClass, textLink } from '@/components/ui';
import { api } from '@/lib/api';

export function ResourceForm<Schema extends z.ZodType>({
  schema,
  path,
  label,
  edit = false,
  deleteLabel,
  children,
  actions,
}: {
  schema: Schema;
  path: string;
  label: string;
  edit?: boolean;
  deleteLabel?: string;
  children: (errors: Record<string, string>) => ReactNode;
  actions?: ReactNode;
}) {
  const [revision, setRevision] = useState(0);
  return (
    <details
      className={edit ? 'min-w-0' : 'min-w-0 max-w-xl rounded-control border border-line bg-surface p-4'}
    >
      <summary className={edit ? `cursor-pointer ${textLink}` : `${buttonClass('primary')} list-none`}>
        {label}
      </summary>
      <div className="mt-4 grid min-w-0 gap-5">
        <SaveForm
          schema={schema}
          send={(body) => api(path, { method: edit ? 'PATCH' : 'POST', body })}
          submitLabel={edit ? 'Kaydet' : 'Ekle'}
          resetKey={String(revision)}
          onSaved={() => {
            if (!edit) setRevision((value) => value + 1);
          }}
        >
          {children}
        </SaveForm>
        {actions}
        {deleteLabel && (
          <ActionForm
            label={deleteLabel}
            variant="danger"
            request={() => ({
              path,
              method: 'DELETE',
              confirm: 'Bu kayıt silinsin mi?',
            })}
          />
        )}
      </div>
    </details>
  );
}
