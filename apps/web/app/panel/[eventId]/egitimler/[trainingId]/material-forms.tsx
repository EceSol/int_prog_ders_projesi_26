'use client';

import { MATERIAL_KINDS, materialInputSchema, materialUploadQuerySchema } from '@gamejam/shared';
import { useRouter } from 'next/navigation';
import { type FormEvent, useState } from 'react';
import { Button, Field, Notice, Select, TextArea } from '@/components/ui';
import { api } from '@/lib/api';
import { MATERIAL_KIND_LABELS } from '@/lib/labels';
import { uploadFile } from '@/lib/upload';
import { useApiForm } from '@/lib/use-api-form';

const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
const kindOptions = (kinds: readonly (typeof MATERIAL_KINDS)[number][]) =>
  kinds.map((kind) => ({ value: kind, label: MATERIAL_KIND_LABELS[kind] }));

/** Yazı ya da bağlantı olarak materyal. Dosya ayrı formdan yüklenir. */
export function AddMaterialForm({ eventId, trainingId }: { eventId: string; trainingId: string }) {
  const router = useRouter();
  const [formKey, setFormKey] = useState(0);
  return (
    <AddFields
      key={formKey}
      eventId={eventId}
      trainingId={trainingId}
      onDone={() => {
        setFormKey((value) => value + 1);
        router.refresh();
      }}
    />
  );
}

function AddFields({
  eventId,
  trainingId,
  onDone,
}: {
  eventId: string;
  trainingId: string;
  onDone: () => void;
}) {
  const { onSubmit, pending, error, fields } = useApiForm({
    schema: materialInputSchema,
    send: (body) => api(`/events/${eventId}/trainings/${trainingId}/materials`, { method: 'POST', body }),
    onSuccess: () => onDone(),
  });
  return (
    <form onSubmit={onSubmit} method="post" noValidate className="grid gap-5">
      {error && <Notice tone="danger">{error.message}</Notice>}
      <div className="grid gap-5 sm:grid-cols-2">
        <Select
          name="kind"
          label="Tür"
          options={kindOptions(MATERIAL_KINDS)}
          defaultValue="note"
          error={fields.kind}
        />
        <Field name="title" label="Başlık" error={fields.title} maxLength={160} autoComplete="off" />
      </div>
      <TextArea
        name="body"
        label="Metin"
        hint="Kısa not ya da kod parçası. Bağlantı vereceksen boş bırak."
        error={fields.body}
        maxLength={10000}
      />
      <Field
        name="url"
        label="Bağlantı"
        type="url"
        inputMode="url"
        placeholder="https://"
        hint="Yalnızca https ile başlayan adresler kabul edilir. Metin yazdıysan boş bırak."
        error={fields.url}
        autoComplete="off"
      />
      <div>
        <Button type="submit" variant="quiet" pending={pending} pendingLabel="Ekleniyor">
          Materyali ekle
        </Button>
      </div>
    </form>
  );
}

interface UploadState {
  pending: boolean;
  percent: number;
  error?: string;
  fields: Record<string, string>;
  done: boolean;
}

/** Dosya yükler (PDF ya da görsel, en çok 20 MB). Yüklenen dosya güvenlik taramasından geçince indirilebilir. */
export function UploadMaterialForm({ eventId, trainingId }: { eventId: string; trainingId: string }) {
  const router = useRouter();
  const [state, setState] = useState<UploadState>({ pending: false, percent: 0, fields: {}, done: false });

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (state.pending) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const file = data.get('file');
    const query = materialUploadQuerySchema.safeParse({ kind: data.get('kind'), title: data.get('title') });

    const fields: Record<string, string> = {};
    if (!query.success)
      for (const issue of query.error.issues) fields[String(issue.path[0])] ??= issue.message;
    if (!(file instanceof File) || file.size === 0) fields.file = 'Yüklemek için bir dosya seç';
    else if (file.size > MAX_UPLOAD_BYTES) fields.file = 'Dosya en fazla 20 MB olabilir';
    if (!query.success || !(file instanceof File) || Object.keys(fields).length > 0) {
      setState({ pending: false, percent: 0, fields, done: false });
      return;
    }

    setState({ pending: true, percent: 0, fields: {}, done: false });
    const search = new URLSearchParams({ kind: query.data.kind, title: query.data.title });
    const result = await uploadFile(
      `/events/${eventId}/trainings/${trainingId}/materials/upload?${search}`,
      file,
      (percent) => setState((current) => ({ ...current, percent })),
    );
    if (!result.ok) {
      setState({
        pending: false,
        percent: 0,
        fields: result.error.fields,
        error: result.error.message,
        done: false,
      });
      return;
    }
    form.reset();
    setState({ pending: false, percent: 0, fields: {}, done: true });
    router.refresh();
  }

  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-5">
      {state.error && <Notice tone="danger">{state.error}</Notice>}
      {state.done && (
        <Notice tone="success">
          Dosya yüklendi. Güvenlik taraması bitince katılımcılar indirebilir; birkaç dakika sonra sayfayı
          yenile.
        </Notice>
      )}
      <div className="grid gap-5 sm:grid-cols-2">
        <Select
          name="kind"
          label="Tür"
          options={kindOptions(['slides', 'pdf', 'note'])}
          defaultValue="slides"
          error={state.fields.kind}
        />
        <Field name="title" label="Başlık" error={state.fields.title} maxLength={160} autoComplete="off" />
      </div>
      <Field
        name="file"
        label="Dosya"
        type="file"
        accept=".pdf,.png,.jpg,.jpeg,.webp,application/pdf,image/png,image/jpeg,image/webp"
        hint="PDF, PNG, JPEG ya da WebP; en çok 20 MB. Kaynak kod ve video için bağlantı ekle."
        error={state.fields.file}
      />
      {state.pending && (
        <label className="grid gap-1.5">
          <span className="font-semibold">Yükleniyor: %{state.percent}</span>
          <progress value={state.percent} max={100} className="w-full" aria-label="Yükleme ilerlemesi" />
        </label>
      )}
      <div>
        <Button type="submit" variant="quiet" pending={state.pending} pendingLabel="Yükleniyor">
          Dosyayı yükle
        </Button>
      </div>
    </form>
  );
}
