'use client';

import { FORM_FIELD_TYPE_LABELS } from '@gamejam/shared';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button, EmptyState, Notice } from '@/components/ui';
import { api } from '@/lib/api';
import type { FormVersionItem } from '@/lib/server-api';
import { formatDateTime } from '@/lib/time';

/** Form sürümleri. Etkin sürüm tektir; eski sürüme dönmek istenirse yeniden etkinleştirilir. */
export function VersionList({
  eventId,
  versions,
  readOnly,
}: {
  eventId: string;
  versions: FormVersionItem[];
  readOnly: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<string>();
  const [error, setError] = useState<string>();

  async function activate(versionId: string) {
    setBusy(versionId);
    setError(undefined);
    const result = await api(`/events/${eventId}/application-form/${versionId}/activate`, { method: 'POST' });
    setBusy(undefined);
    if (result.ok) router.refresh();
    else setError(result.error.message);
  }

  if (versions.length === 0) {
    return (
      <div className="mt-3">
        <EmptyState title="Henüz özel soru yok">
          Soru eklemezsen adaylar yalnızca sabit alanları doldurur. İstersen aşağıdan ilk sürümü oluştur.
        </EmptyState>
      </div>
    );
  }

  return (
    <div className="mt-3 grid gap-3">
      {error && <Notice tone="danger">{error}</Notice>}
      <ol className="divide-y divide-line border-y border-line">
        {versions.map((version) => (
          <li key={version.id} className="flex flex-wrap items-start gap-x-6 gap-y-3 py-4">
            <div className="min-w-0 flex-1">
              <p className="font-semibold">
                Sürüm {version.version}
                {version.isActive && (
                  <span className="ml-3 rounded-control border border-action px-2 py-0.5 text-[0.9375rem] text-action-strong">
                    Etkin
                  </span>
                )}
              </p>
              <p className="text-ink-soft">
                {formatDateTime(version.createdAt)} · {version.fields.length} soru ·{' '}
                {version.applicationCount} başvuru bu sürümde
              </p>
              {version.fields.length > 0 && (
                <ul className="mt-2 grid gap-0.5 text-[0.9375rem]">
                  {version.fields.map((field) => (
                    <li key={field.key} className="wrap-anywhere">
                      {field.label}{' '}
                      <span className="text-ink-soft">
                        ({FORM_FIELD_TYPE_LABELS[field.type]}
                        {field.required ? ', zorunlu' : ''})
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            {!readOnly && !version.isActive && (
              <Button
                type="button"
                variant="quiet"
                pending={busy === version.id}
                pendingLabel="Etkinleştiriliyor"
                disabled={busy !== undefined}
                aria-label={`Sürüm ${version.version}: etkinleştir`}
                onClick={() => activate(version.id)}
              >
                Etkinleştir
              </Button>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}
