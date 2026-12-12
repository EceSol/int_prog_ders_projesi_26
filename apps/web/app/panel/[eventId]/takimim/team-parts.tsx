'use client';

import { updateTeamDutySchema, updateTeamSchema } from '@gamejam/shared';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ConfirmButton } from '@/components/confirm-button';
import { SaveForm } from '@/components/save-form';
import { Button, Field, Notice, TextArea } from '@/components/ui';
import { api, type ApiResult } from '@/lib/api';
import { uploadFile } from '@/lib/upload';

const invalid = (message: string): ApiResult<never> => ({
  ok: false,
  error: { code: 'VALIDATION_FAILED', message, fields: {} },
});

/** Takım adı, kısa tanıtım ve GitHub deposu. Yalnızca kendi takımının üyeleri değiştirir. */
export function TeamProfileForm({
  eventId,
  team,
}: {
  eventId: string;
  team: { name: string; bio: string; repositoryUrl: string | null };
}) {
  return (
    <SaveForm
      schema={updateTeamSchema}
      send={(body) => api(`/events/${eventId}/my/team`, { method: 'PATCH', body })}
      resetKey={`${team.name}|${team.bio}|${team.repositoryUrl}`}
    >
      {(errors) => (
        <>
          <Field
            name="name"
            label="Takım adı"
            hint="Etkinlikte benzersiz olmalı."
            defaultValue={team.name}
            error={errors.name}
            maxLength={50}
          />
          <TextArea
            name="bio"
            label="Kısa tanıtım"
            hint="En fazla 500 karakter."
            rows={4}
            defaultValue={team.bio}
            error={errors.bio}
          />
          <Field
            name="repositoryUrl"
            label="GitHub deposu"
            hint="https://github.com/kullanici/depo biçiminde. Boş bırakırsan bağlantı kaldırılır."
            type="url"
            inputMode="url"
            autoComplete="off"
            defaultValue={team.repositoryUrl ?? ''}
            error={errors.repositoryUrl}
          />
        </>
      )}
    </SaveForm>
  );
}

const MAX_LOGO_BYTES = 2 * 1024 * 1024;
const LOGO_TYPES = ['image/png', 'image/jpeg', 'image/webp'];

export function LogoUpload({ eventId }: { eventId: string }) {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  /** Seçili dosyayı kutudan da silmek için kutu yeniden kurulur. */
  const [round, setRound] = useState(0);
  const [state, setState] = useState<{
    pending: boolean;
    progress: number;
    error?: string;
    done?: boolean;
  }>({ pending: false, progress: 0 });

  async function upload() {
    if (!file) {
      setState({ pending: false, progress: 0, error: 'Önce bir görsel seç.' });
      return;
    }
    if (!LOGO_TYPES.includes(file.type)) {
      setState({ pending: false, progress: 0, error: 'Logo PNG, JPEG ya da WebP olmalı.' });
      return;
    }
    if (file.size > MAX_LOGO_BYTES) {
      setState({ pending: false, progress: 0, error: 'Logo en fazla 2 MB olabilir.' });
      return;
    }
    setState({ pending: true, progress: 0 });
    const result = await uploadFile<{ fileId: string; status: string }>(
      `/events/${eventId}/my/team/logo`,
      file,
      (progress) => setState((current) => ({ ...current, progress })),
    );
    if (!result.ok) {
      setState({ pending: false, progress: 0, error: result.error.message });
      return;
    }
    setFile(null);
    setRound((current) => current + 1);
    setState({ pending: false, progress: 100, done: true });
    router.refresh();
  }

  return (
    <div className="grid max-w-2xl gap-3">
      <Field
        key={round}
        name="logo"
        label="Takım logosu"
        hint="PNG, JPEG ya da WebP, en fazla 2 MB. Güvenlik taramasından geçince görünür."
        type="file"
        accept={LOGO_TYPES.join(',')}
        onChange={(event) => {
          setFile(event.target.files?.[0] ?? null);
          setState({ pending: false, progress: 0 });
        }}
      />
      <div className="flex flex-wrap items-center gap-4">
        <Button
          type="button"
          variant="quiet"
          onClick={upload}
          pending={state.pending}
          pendingLabel={`Yükleniyor %${state.progress}`}
        >
          Logoyu yükle
        </Button>
        {state.done && <Notice tone="success">Logo yüklendi; taranınca görünür.</Notice>}
      </div>
      {state.error && <Notice tone="danger">{state.error}</Notice>}
    </div>
  );
}

/** Takım arkadaşının görevi (örn. "Oyun mekaniği"). */
export function EditDuty({
  eventId,
  participantId,
  name,
  duty,
}: {
  eventId: string;
  participantId: string;
  name: string;
  duty: string;
}) {
  const router = useRouter();
  const [value, setValue] = useState(duty);
  return (
    <ConfirmButton
      label="Görevi yaz"
      title={`${name} için görev`}
      confirmLabel="Kaydet"
      pendingLabel="Kaydediliyor"
      onConfirm={async () => {
        const parsed = updateTeamDutySchema.safeParse({ duty: value });
        if (!parsed.success) return invalid(parsed.error.issues[0]?.message ?? 'Görevi kontrol et.');
        return api(`/events/${eventId}/my/team/members/${participantId}`, {
          method: 'PATCH',
          body: parsed.data,
        });
      }}
      onDone={() => router.refresh()}
    >
      <Field
        name="duty"
        label="Görev"
        hint="En fazla 100 karakter. Boş bırakırsan görev kalkar."
        value={value}
        onChange={(event) => setValue(event.target.value)}
        maxLength={100}
      />
    </ConfirmButton>
  );
}
