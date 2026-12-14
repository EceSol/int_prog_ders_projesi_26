'use client';

import { ATTENDANCE_STATUSES, manualAttendanceSchema } from '@gamejam/shared';
import { useRouter } from 'next/navigation';
import { StatusBadge } from '@/components/status-badge';
import { Button, EmptyState, Field, Notice, Select } from '@/components/ui';
import { api } from '@/lib/api';
import { formatDateTime, formatTime } from '@/lib/format';
import { ATTENDANCE_STATUS_LABELS } from '@/lib/labels';
import type { RosterRow } from '@/lib/training-types';
import { useApiForm } from '@/lib/use-api-form';

const statusOptions = ATTENDANCE_STATUSES.map((status) => ({
  value: status,
  label: ATTENDANCE_STATUS_LABELS[status],
}));
const METHOD_LABELS = { qr: 'QR ile', manual: 'Elle' } as const;

/** Katılımcı listesi ve elle yoklama. Var olan kaydı değiştirmek gerekçe ister ve geçmişe yazılır. */
export function Roster({
  eventId,
  sessionId,
  roster,
  canChange,
}: {
  eventId: string;
  sessionId: string;
  roster: RosterRow[];
  canChange: boolean;
}) {
  if (roster.length === 0) {
    return (
      <EmptyState title="Etkinlikte aktif katılımcı yok">
        Katılımcılar daveti kabul edince burada görünür.
      </EmptyState>
    );
  }
  return (
    <ul className="grid gap-3">
      {roster.map((row) => (
        <li key={row.participantId} className="rounded-control border border-line bg-surface p-4">
          <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
            <div className="min-w-0">
              <p className="font-semibold wrap-anywhere">{row.name}</p>
              <p className="text-[0.9375rem] text-ink-soft wrap-anywhere">{row.email}</p>
            </div>
            {row.record ? (
              <p className="flex flex-wrap items-center gap-2 text-[0.9375rem] text-ink-soft">
                <StatusBadge tone={row.record.status === 'absent' ? 'bad' : 'good'}>
                  {ATTENDANCE_STATUS_LABELS[row.record.status]}
                </StatusBadge>
                {METHOD_LABELS[row.record.method]} · {formatTime(row.record.recordedAt)}
              </p>
            ) : (
              <StatusBadge>Kayıt yok</StatusBadge>
            )}
          </div>
          {row.participantStatus !== 'active' && (
            <p className="mt-2 text-[0.9375rem] text-ink-soft">Bu kişi etkinlikten ayrılmış.</p>
          )}
          {row.changes.length > 0 && (
            <details className="mt-3">
              <summary className="font-semibold">Değişiklik geçmişi ({row.changes.length})</summary>
              <ul className="mt-2 grid gap-1.5 text-[0.9375rem]">
                {row.changes.map((change, index) => (
                  <li key={index}>
                    {ATTENDANCE_STATUS_LABELS[change.fromStatus]} →{' '}
                    {ATTENDANCE_STATUS_LABELS[change.toStatus]}
                    {' · '}
                    {change.changedBy} ·{' '}
                    <time dateTime={change.createdAt}>{formatDateTime(change.createdAt)}</time>
                    <br />
                    <span className="text-ink-soft">Gerekçe: {change.reason}</span>
                  </li>
                ))}
              </ul>
            </details>
          )}
          {canChange && (row.participantStatus === 'active' || row.record) && (
            <MarkForm
              key={`${row.record?.status ?? 'yok'}-${row.changes.length}`}
              eventId={eventId}
              sessionId={sessionId}
              row={row}
            />
          )}
        </li>
      ))}
    </ul>
  );
}

function MarkForm({ eventId, sessionId, row }: { eventId: string; sessionId: string; row: RosterRow }) {
  const router = useRouter();
  const { onSubmit, pending, error, fields } = useApiForm({
    schema: manualAttendanceSchema,
    extra: { participantId: row.participantId },
    send: (body) =>
      api(`/events/${eventId}/attendance/sessions/${sessionId}/records`, { method: 'POST', body }),
    onSuccess: () => {
      router.refresh();
      return true; // Sayfa yenilenince form (anahtarı değiştiği için) yeniden kurulur.
    },
  });
  return (
    <form onSubmit={onSubmit} method="post" noValidate className="mt-4 grid gap-3 border-t border-line pt-4">
      {error && <Notice tone="danger">{error.message}</Notice>}
      <div className="grid gap-3 sm:grid-cols-[12rem_minmax(0,1fr)_auto] sm:items-end">
        <Select
          name="status"
          label={row.record ? 'Yeni durum' : 'Durum'}
          options={statusOptions}
          defaultValue={row.record?.status ?? 'present'}
          error={fields.status}
        />
        <Field
          name="reason"
          label="Gerekçe"
          hint={row.record ? 'Var olan kaydı değiştirirken zorunlu.' : 'İsteğe bağlı.'}
          error={fields.reason}
          maxLength={500}
          autoComplete="off"
        />
        <Button type="submit" variant="quiet" pending={pending} pendingLabel="Kaydediliyor">
          {row.record ? 'Değiştir' : 'Kaydet'}
        </Button>
      </div>
    </form>
  );
}
