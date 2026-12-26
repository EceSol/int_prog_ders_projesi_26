'use client';

import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import { ConfirmButton } from './confirm-button';
import { Button } from './ui';

/** Liste satırının sağındaki düğmeler: taşı, düzenle, sil. Silme onay penceresinden geçer. */
export function RowActions({
  subject,
  index,
  count,
  busy,
  onMove,
  onEdit,
  deletePath,
  deleteText,
  readOnly,
}: {
  /** Ekran okuyucu için kaydın adı: "Yukarı taşı" tek başına hangi kayıt olduğunu söylemez. */
  subject: string;
  index: number;
  count: number;
  busy: boolean;
  onMove: (by: -1 | 1) => void;
  onEdit: () => void;
  deletePath?: string;
  deleteText?: string;
  readOnly: boolean;
}) {
  const router = useRouter();
  if (readOnly) return null;
  return (
    <div className="flex flex-wrap gap-2">
      <Button
        type="button"
        variant="quiet"
        className="px-3"
        disabled={busy || index === 0}
        aria-label={`${subject}: yukarı taşı`}
        onClick={() => onMove(-1)}
      >
        Yukarı
      </Button>
      <Button
        type="button"
        variant="quiet"
        className="px-3"
        disabled={busy || index === count - 1}
        aria-label={`${subject}: aşağı taşı`}
        onClick={() => onMove(1)}
      >
        Aşağı
      </Button>
      <Button
        type="button"
        variant="quiet"
        className="px-3"
        aria-label={`${subject}: düzenle`}
        onClick={onEdit}
      >
        Düzenle
      </Button>
      {deletePath && (
        <ConfirmButton
          label="Sil"
          tone="danger"
          title="Kayıt silinsin mi?"
          confirmLabel="Sil"
          pendingLabel="Siliniyor"
          onConfirm={() => api(deletePath, { method: 'DELETE' })}
          onDone={() => router.refresh()}
        >
          <p className="font-semibold wrap-anywhere">{subject}</p>
          <p>{deleteText}</p>
        </ConfirmButton>
      )}
    </div>
  );
}
