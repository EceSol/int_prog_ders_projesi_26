'use client';

import { submitLinkVersionSchema } from '@gamejam/shared';
import { useRouter } from 'next/navigation';
import { useEffect, useId, useRef, useState } from 'react';
import { ConfirmButton } from '@/components/confirm-button';
import { SaveForm } from '@/components/save-form';
import { Button, EmptyState, Field, Notice, textLink } from '@/components/ui';
import { api } from '@/lib/api';
import { GAME_VERSION_STATUS_LABELS, formatBytes } from '@/lib/labels';
import type { GameVersionView } from '@/lib/server-api';
import { formatDateTime } from '@/lib/time';
import { uploadFile } from '@/lib/upload';
import { Badge, DataTable, td, th } from '../../kabul/_parts';

/** İşlenen sürüm varken durum bu aralıkla yenilenir; en fazla MAX_CHECKS kez, sonra elle yenilenir. */
const CHECK_EVERY_MS = 4000;
const MAX_CHECKS = 60;

const TONE = { processing: 'plain', ready: 'success', invalid: 'danger' } as const;

/**
 * Sürümler: her teslim ayrı bir kayıttır. HTML5 oyun zip olarak yüklenir (taranır, açılır, tarayıcıda oynanır)
 * ya da indirme bağlantısı verilir. Kesin sürüm jüriye ve sonuçlara giren sürümdür. Oyunu yayımlamak
 * organizatörün onayıyla olur.
 */
export function Versions({
  eventId,
  versions,
  canSubmit,
  canEdit,
  maxBuildBytes,
  maxVersions,
}: {
  eventId: string;
  versions: GameVersionView[];
  /** Jam başladı ve son tarih geçmedi. */
  canSubmit: boolean;
  canEdit: boolean;
  maxBuildBytes: number;
  maxVersions: number;
}) {
  const router = useRouter();
  const inputId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [percent, setPercent] = useState<number>();
  const [message, setMessage] = useState<{ tone: 'danger' | 'success'; text: string }>();
  const pending = percent !== undefined;
  const processing = versions.some((version) => version.status === 'processing');
  const full = versions.length >= maxVersions;

  useEffect(() => {
    if (!processing) return;
    let checks = 0;
    const timer = setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      if (++checks > MAX_CHECKS) {
        clearInterval(timer);
        return;
      }
      router.refresh();
    }, CHECK_EVERY_MS);
    return () => clearInterval(timer);
  }, [processing, router]);

  async function upload() {
    const file = input.current?.files?.[0];
    if (!file) {
      setMessage({ tone: 'danger', text: 'Önce bir zip dosyası seç.' });
      return;
    }
    if (file.size > maxBuildBytes) {
      setMessage({ tone: 'danger', text: `Dosya en fazla ${formatBytes(maxBuildBytes)} olabilir.` });
      return;
    }
    setMessage(undefined);
    setPercent(0);
    const result = await uploadFile(`/events/${eventId}/game/versions/html5`, file, setPercent);
    setPercent(undefined);
    if (!result.ok) {
      setMessage({ tone: 'danger', text: result.error.message });
      return;
    }
    if (input.current) input.current.value = '';
    setMessage({
      tone: 'success',
      text: 'Zip alındı, teslimin kaydedildi. Güvenlik taramasından geçince açılır ve tarayıcıda oynanabilir olur.',
    });
    router.refresh();
  }

  return (
    <div className="grid gap-8">
      {versions.length === 0 ? (
        <EmptyState title="Henüz sürüm teslim etmedin">
          {canSubmit
            ? 'HTML5 oyununu zip olarak yükle ya da indirme bağlantısı ver.'
            : 'Teslim açıldığında buradan sürüm gönderebilirsin.'}
        </EmptyState>
      ) : (
        <DataTable label="Teslim edilen sürümler, en yenisi önce" minWidth="min-w-[52rem]">
          <thead>
            <tr>
              <th className={th}>Sürüm</th>
              <th className={th}>Tür</th>
              <th className={th}>Durum</th>
              <th className={th}>Teslim</th>
              <th className={th}>
                <span className="sr-only">İşlem</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {versions.map((version) => (
              <tr key={version.id}>
                <th scope="row" className={`${td} font-normal`}>
                  <span className="font-semibold">Sürüm {version.version}</span>
                  {version.isFinal && (
                    <span className="block text-[0.9375rem] font-semibold">Kesin sürüm</span>
                  )}
                  {version.isPublished && (
                    <span className="block text-[0.9375rem] text-ink-soft">Yayında</span>
                  )}
                </th>
                <td className={td}>
                  {version.kind === 'html5' ? 'HTML5 zip' : 'İndirme bağlantısı'}
                  {version.downloadUrl && (
                    <a
                      href={version.downloadUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`${textLink} block max-w-[16rem] text-[0.9375rem] wrap-anywhere`}
                    >
                      Bağlantıyı aç
                    </a>
                  )}
                  {version.notes && (
                    <span className="block max-w-[16rem] text-[0.9375rem] text-ink-soft wrap-anywhere">
                      {version.notes}
                    </span>
                  )}
                </td>
                <td className={td}>
                  <Badge tone={TONE[version.status]}>{GAME_VERSION_STATUS_LABELS[version.status]}</Badge>
                  {version.status === 'processing' && (
                    <span className="block max-w-[16rem] text-[0.9375rem] text-ink-soft" aria-live="polite">
                      Taranıyor ve açılıyor; durum kendiliğinden güncellenir.
                    </span>
                  )}
                  {version.status === 'ready' && version.isPlayableInBrowser && (
                    <span className="block text-[0.9375rem] text-ink-soft">Tarayıcıda oynanır</span>
                  )}
                  {version.statusDetail && (
                    <span className="block max-w-[18rem] text-[0.9375rem] text-danger wrap-anywhere">
                      {version.statusDetail}
                    </span>
                  )}
                </td>
                <td className={td}>
                  {formatDateTime(version.submittedAt)}
                  <span className="block text-[0.9375rem] text-ink-soft">{version.submittedByName}</span>
                </td>
                <td className={td}>
                  {canEdit && version.status !== 'invalid' && !version.isFinal && (
                    <ConfirmButton
                      label="Kesin sürüm yap"
                      title={`Sürüm ${version.version} kesin sürüm olsun mu?`}
                      confirmLabel="Kesin sürüm yap"
                      pendingLabel="Kaydediliyor"
                      onConfirm={() =>
                        api(`/events/${eventId}/game/versions/${version.id}/final`, {
                          method: 'POST',
                          body: {},
                        })
                      }
                      onDone={() => router.refresh()}
                    >
                      <p>
                        Jüri ve sonuçlar bu sürümü esas alır. Bir oyunun tek kesin sürümü olur; öncekinden
                        vazgeçilmiş olur. Süre dolmadan başka bir sürümü kesin yapabilirsin.
                      </p>
                    </ConfirmButton>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </DataTable>
      )}

      {canSubmit && !full && (
        <div className="grid gap-8 lg:grid-cols-2 lg:gap-10">
          <div className="grid content-start gap-2">
            <h3 className="text-lg font-bold">HTML5 oyunu yükle</h3>
            <label htmlFor={inputId} className="font-semibold">
              Oyun zip dosyası
            </label>
            <input
              ref={input}
              id={inputId}
              type="file"
              accept=".zip,application/zip"
              disabled={pending}
              aria-describedby={`${inputId}-ipucu`}
              className="w-full rounded-control border border-field bg-surface px-3.5 py-2.5 text-ink file:mr-4 file:rounded-control file:border-0 file:bg-ground file:px-3 file:py-1.5 file:font-semibold file:text-ink"
            />
            <p id={`${inputId}-ipucu`} className="text-[0.9375rem] text-ink-soft">
              En çok {formatBytes(maxBuildBytes)}. Zip’in kökünde (ya da tek bir klasörün içinde) index.html
              olmalı. Oyun ayrı, kısıtlı bir kutuda çalışır: sitenin oturumuna ve verilerine erişemez.
            </p>
            {pending && (
              <div className="grid gap-1">
                <progress value={percent} max={100} aria-label="Yükleme ilerlemesi" className="w-full" />
                <p className="text-[0.9375rem] text-ink-soft" aria-live="polite">
                  %{percent} yüklendi
                </p>
              </div>
            )}
            <div>
              <Button type="button" onClick={upload} pending={pending} pendingLabel="Yükleniyor">
                Zip’i yükle
              </Button>
            </div>
          </div>

          <div className="grid content-start gap-2">
            <h3 className="text-lg font-bold">İndirme bağlantısı ver</h3>
            <p className="text-ink-soft">
              Tarayıcıda oynanmayan oyunlar için: https ile başlayan bir indirme adresi.
            </p>
            <SaveForm
              schema={submitLinkVersionSchema}
              resetKey={String(versions.length)}
              submitLabel="Bağlantıyı teslim et"
              pendingLabel="Teslim ediliyor"
              savedMessage="Sürüm teslim edildi."
              send={(body) => api(`/events/${eventId}/game/versions/link`, { method: 'POST', body })}
            >
              {(errors) => (
                <>
                  <Field
                    name="downloadUrl"
                    label="İndirme bağlantısı"
                    type="url"
                    autoComplete="off"
                    error={errors.downloadUrl}
                  />
                  <Field
                    name="notes"
                    label="Sürüm notu"
                    hint="İsteğe bağlı: neyin değiştiğini kısaca yaz."
                    autoComplete="off"
                    error={errors.notes}
                  />
                </>
              )}
            </SaveForm>
          </div>
        </div>
      )}
      {canSubmit && full && (
        <p className="text-ink-soft">
          Bir oyunun en fazla {maxVersions} sürümü olabilir; yeni sürüm teslim edemezsin.
        </p>
      )}
      {message && <Notice tone={message.tone}>{message.text}</Notice>}
    </div>
  );
}
