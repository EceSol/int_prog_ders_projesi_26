'use client';

import { signInLinkSchema } from '@gamejam/shared';
import { useState } from 'react';
import { Button, Field, Notice, Select } from '@/components/ui';
import { api } from '@/lib/api';
import type { ApplicantEvent } from '@/lib/server-api';
import { useApiForm } from '@/lib/use-api-form';

/**
 * Parolasız giriş: etkinlik ve okul e-postası yazılır, e-postaya 30 dakika geçerli bir bağlantı gelir.
 * Hesabın var olup olmadığı bilerek söylenmez.
 */
export function RequestLinkForm({
  events,
  initialEventId,
}: {
  events: ApplicantEvent[];
  initialEventId?: string;
}) {
  const [eventId, setEventId] = useState(
    events.find((event) => event.id === initialEventId)?.id ?? events[0]?.id ?? '',
  );
  const [sentTo, setSentTo] = useState<string>();
  const selected = events.find((event) => event.id === eventId);

  const { onSubmit, pending, error, fields } = useApiForm({
    schema: signInLinkSchema,
    send: async (body) => {
      setSentTo(undefined);
      const result = await api('/applicant/sign-in-link', { method: 'POST', body });
      if (result.ok) setSentTo(body.email);
      return result;
    },
  });

  return (
    // method="post": betik yüklenmeden gönderilirse adres adres çubuğuna yazılmaz.
    <form onSubmit={onSubmit} method="post" noValidate className="mt-6 grid max-w-md gap-5">
      {error && <Notice tone="danger">{error.message}</Notice>}
      {sentTo && (
        <Notice tone="success">
          <strong className="wrap-anywhere">{sentTo}</strong> adresi bu etkinlikte başvuru yapabilen bir
          adresse giriş bağlantısı yola çıktı. Bağlantı 30 dakika geçerli ve bir kez kullanılabilir.
          Gelmediyse istenmeyen klasörüne bak.
        </Notice>
      )}
      <Select
        name="eventId"
        label="Etkinlik"
        value={eventId}
        onChange={(event) => setEventId(event.target.value)}
        options={events.map((event) => ({ value: event.id, label: `${event.name} (${event.year})` }))}
        error={fields.eventId}
        hint={
          selected?.state === 'closed'
            ? 'Bu etkinliğin başvuru süresi bitti. Daha önce başvurduysan durumunu görmek için bağlantı isteyebilirsin.'
            : undefined
        }
      />
      <Field
        name="email"
        label="Okul e-posta adresin"
        type="email"
        autoComplete="email"
        inputMode="email"
        error={fields.email}
        hint={
          selected
            ? `Yalnızca ${selected.emailDomains.map((domain) => `@${domain}`).join(', ')} adresleriyle başvurulabilir.`
            : undefined
        }
      />
      <Button
        type="submit"
        pending={pending}
        pendingLabel="Gönderiliyor"
        className="min-h-12 w-full sm:w-auto"
      >
        {sentTo ? 'Bağlantıyı yeniden gönder' : 'Giriş bağlantısı gönder'}
      </Button>
    </form>
  );
}
