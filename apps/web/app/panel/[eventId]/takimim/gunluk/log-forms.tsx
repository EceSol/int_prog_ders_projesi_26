'use client';

import { devlogInputSchema, WORKSPACE_LIMITS } from '@gamejam/shared';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ActionForm } from '@/components/action-form';
import { SaveForm } from '@/components/save-form';
import { Field, TextArea, textLink } from '@/components/ui';
import { api } from '@/lib/api';
import type { Devlog } from '@/lib/workspace';

export function LogForm({ path, log, firstPage }: { path: string; log?: Devlog; firstPage?: string }) {
  const [revision, setRevision] = useState(0);
  const router = useRouter();
  return (
    <SaveForm
      schema={devlogInputSchema}
      send={(body) => api(path, { method: log ? 'PATCH' : 'POST', body })}
      resetKey={log?.updatedAt ?? String(revision)}
      onSaved={() => {
        if (!log) setRevision((value) => value + 1);
        if (firstPage) router.push(firstPage);
      }}
      submitLabel={log ? 'Kaydet' : 'Günlüğe yaz'}
    >
      {(fields) => (
        <>
          <Field
            name="title"
            label="Başlık"
            required
            maxLength={WORKSPACE_LIMITS.title}
            defaultValue={log?.title}
            error={fields.title}
          />
          <TextArea
            name="body"
            label="Günlük metni"
            required
            maxLength={WORKSPACE_LIMITS.devlogBody}
            defaultValue={log?.body}
            error={fields.body}
          />
        </>
      )}
    </SaveForm>
  );
}

export function LogActions({ path, log }: { path: string; log: Devlog }) {
  return (
    <>
      <details className="max-w-xl">
        <summary className={textLink}>Kaydı düzenle</summary>
        <div className="mt-3">
          <LogForm path={path} log={log} />
        </div>
      </details>
      <ActionForm
        label="Kaydı sil"
        variant="danger"
        request={() => ({
          path,
          method: 'DELETE',
          confirm: 'Bu günlük kaydı silinsin mi?',
        })}
      />
    </>
  );
}
