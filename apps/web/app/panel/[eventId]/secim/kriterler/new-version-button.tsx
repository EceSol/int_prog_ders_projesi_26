'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button, Notice } from '@/components/ui';
import { api } from '@/lib/api';

export function NewVersionButton({
  eventId,
  copyFromActive,
  label,
}: {
  eventId: string;
  copyFromActive: boolean;
  label: string;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();

  async function create() {
    setPending(true);
    setError(undefined);
    const result = await api(`/events/${eventId}/criteria-sets`, {
      method: 'POST',
      body: { copyFromActive },
    });
    setPending(false);
    if (!result.ok) {
      setError(result.error.message);
      return;
    }
    router.refresh();
  }

  return (
    <div className="grid justify-items-start gap-3">
      <Button type="button" pending={pending} pendingLabel="Hazırlanıyor" onClick={create}>
        {label}
      </Button>
      {error && <Notice tone="danger">{error}</Notice>}
    </div>
  );
}
