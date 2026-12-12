'use client';

import { createSelectionListSchema, recuseSchema } from '@gamejam/shared';
import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { z } from 'zod';
import { ConfirmButton } from '@/components/confirm-button';
import { Button, Notice, TextArea } from '@/components/ui';
import { type ApiResult, api } from '@/lib/api';

const correctionSchema = z.object({ reason: recuseSchema.shape.reason });

interface Created {
  id: string;
  version: number;
  entryCount: number;
  correction: boolean;
  missing: unknown[];
}

/**
 * Kesinleşmiş liste yoksa puanlardan yeni taslak hesaplanır. Varsa bu bir düzeltme sürümüdür:
 * eski liste saklanır, gerekçe zorunludur.
 *
 * Açık bir taslak varsa yeni liste onun yerine geçer ve taslaktaki elle değişiklikler yeni listeye taşınmaz
 * (yeni liste puanlardan ya da kesinleşmiş listeden baştan hazırlanır). Geri alınamayan bu kayıp için, hangi
 * taslağın gideceği söylenerek onay istenir. Onaylanan taslağın kimliği ve içerik sürümü API'ye gönderilir:
 * sen bakarken başkası taslağı değiştirdiyse ya da yenisini açtıysa API işlemi reddeder.
 * `recompute`: bayat taslağı yenilemek için aynı akış.
 */
export function CreateListForm({
  eventId,
  hasFinal,
  draft,
  recompute = false,
}: {
  eventId: string;
  hasFinal: boolean;
  /** Yerine geçilecek açık taslak; yoksa onay penceresi çıkmaz ve API'ye "taslak yok" diye gönderilir. */
  draft?: { id: string; version: number; manual: number; revision: string };
  recompute?: boolean;
}) {
  const router = useRouter();
  const [reason, setReason] = useState('');
  const [fieldError, setFieldError] = useState<string>();
  const [error, setError] = useState<string>();
  const [pending, setPending] = useState(false);
  const created = useRef<Created>(undefined);

  async function create(): Promise<ApiResult<Created>> {
    const body = {
      ...(hasFinal ? { reason } : {}),
      expectedDraft: draft ? { id: draft.id, revision: draft.revision } : null,
    };
    const parsed = hasFinal
      ? correctionSchema.safeParse({ reason })
      : createSelectionListSchema.safeParse(body);
    if (!parsed.success) {
      const message = parsed.error.issues[0]?.message ?? 'Gerekçe yaz';
      setFieldError(message);
      return { ok: false, error: { code: 'VALIDATION_FAILED', message, fields: {} } };
    }
    setFieldError(undefined);
    const response = await api<Created>(`/events/${eventId}/selection-lists`, {
      method: 'POST',
      body: hasFinal ? { reason: parsed.data.reason, expectedDraft: body.expectedDraft } : body,
    });
    if (response.ok) created.current = response.data;
    // Taslak değişmişse sayfa güncel taslakla yenilenir; onay penceresi yeni bilgiyle açık kalır.
    else if (response.error.code === 'CONFLICT') router.refresh();
    return response;
  }

  function openCreated() {
    if (!created.current) return;
    router.push(`/panel/${eventId}/secim/liste?liste=${created.current.id}`);
    router.refresh();
  }

  async function createDirectly() {
    setPending(true);
    setError(undefined);
    const result = await create();
    setPending(false);
    if (!result.ok) {
      if (Object.keys(result.error.fields).length > 0 || result.error.code !== 'VALIDATION_FAILED') {
        setError(result.error.message);
      }
      return;
    }
    openCreated();
  }

  const label = recompute
    ? 'Listeyi yeniden hesapla'
    : hasFinal
      ? 'Düzeltme sürümü aç'
      : 'Yeni liste hesapla';

  const reasonField = (
    <TextArea
      name="reason"
      label="Düzeltme gerekçesi"
      hint="Kesinleşmiş liste silinmez; düzeltme yeni bir sürüm olarak açılır ve gerekçesi kayda geçer."
      rows={3}
      value={reason}
      error={fieldError}
      onChange={(event) => setReason(event.target.value)}
    />
  );
  // Onay penceresi açılacaksa gerekçe alanı pencerenin içinde durur: hata görünür ve düzeltilebilir.
  const reasonInDialog = hasFinal && draft !== undefined;

  return (
    <div className="grid max-w-prose gap-4">
      {error && <Notice tone="danger">{error}</Notice>}
      {hasFinal ? (
        !reasonInDialog && reasonField
      ) : (
        <p className="text-ink-soft">
          {recompute
            ? 'Yeni liste, şu anki puanlardan baştan hesaplanır.'
            : 'Liste, gönderilmiş puanlardan hesaplanır. Taslağı kesinleştirmeden önce elle değiştirebilirsin.'}
        </p>
      )}
      <div>
        {draft ? (
          <ConfirmButton
            label={label}
            title={`Sürüm ${draft.version} taslağının yerine geçsin mi?`}
            confirmLabel="Yeni listeyi hazırla"
            pendingLabel="Hazırlanıyor"
            onConfirm={create}
            onDone={openCreated}
          >
            <p>
              Açık taslak olan <strong>sürüm {draft.version}</strong> “Yerine yenisi geçti” olarak saklanır ve
              yerine yeni bir taslak açılır.
            </p>
            {hasFinal ? (
              // Düzeltme taslağı kesinleşmiş listenin elle değişikliklerini zaten taşır; sayı verilirse
              // taşınanlar da "kaybolacak" diye yanlış sayılırdı.
              <p>
                Bu taslakta kesinleşmiş listeye göre yaptığın elle değişiklikler (varsa) yeni taslağa
                taşınmaz; yeni taslak, kesinleşmiş listenin kopyası olarak açılır. Değişikliklerin kaydı
                denetim geçmişinde kalır.
              </p>
            ) : (
              <>
                <p>
                  {draft.manual > 0
                    ? `Bu taslakta elle yaptığın ${draft.manual} değişiklik yeni listeye taşınmaz; yeniden yapman gerekir. Değişikliklerin kaydı denetim geçmişinde kalır.`
                    : 'Bu taslakta elle yapılmış bir değişiklik yok, kaybolacak bir şey yok.'}
                </p>
                <p>Yeni taslak, şu anki puanlardan baştan hesaplanır.</p>
              </>
            )}
            {reasonInDialog && reasonField}
          </ConfirmButton>
        ) : (
          <Button type="button" pending={pending} pendingLabel="Hazırlanıyor" onClick={createDirectly}>
            {label}
          </Button>
        )}
      </div>
    </div>
  );
}
