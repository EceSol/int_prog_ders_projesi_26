'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { Button, Notice } from '@/components/ui';
import { api } from '@/lib/api';
import { uploadFile } from '@/lib/upload';

type ScanStatus = 'quarantined' | 'clean' | 'rejected' | 'scan_failed';

export type ImageState =
  { status: 'empty' | 'removed' | 'uploading' } | { status: ScanStatus; id: string; name?: string };

const MAX_BYTES = 5 * 1024 * 1024;

export function EventImageField({
  path,
  label,
  image,
  onChange,
  readOnly,
  error,
}: {
  path: string;
  label: string;
  image: ImageState;
  onChange: (image: ImageState) => void;
  readOnly: boolean;
  error?: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  const id = useId();
  const [progress, setProgress] = useState(0);
  const [message, setMessage] = useState('');
  const [check, setCheck] = useState(0);
  const pendingId = image.status === 'quarantined' ? image.id : undefined;
  const pendingName = image.status === 'quarantined' ? image.name : undefined;

  useEffect(() => {
    if (!pendingId) return;
    const fileId = pendingId;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    let attempts = 0;
    async function poll() {
      const result = await api<{ status: ScanStatus }>(path + '/' + fileId);
      if (cancelled) return;
      if (result.ok && result.data.status !== 'quarantined') {
        setMessage('');
        onChange({ id: fileId, name: pendingName, status: result.data.status });
        return;
      }
      if (++attempts < 60) timer = setTimeout(() => void poll(), 4000);
      else
        setMessage('Tarama henüz tamamlanmadı. Durumu yeniden denetleyebilir veya seçimi kaldırabilirsin.');
    }
    timer = setTimeout(() => void poll(), 1000);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [check, onChange, path, pendingId, pendingName]);

  async function upload() {
    const file = input.current?.files?.[0];
    if (!file) {
      setMessage('Önce bir görsel seç.');
      return;
    }
    if (file.size > MAX_BYTES) {
      setMessage('Görsel en fazla 5 MB olabilir.');
      return;
    }
    setMessage('');
    setProgress(0);
    onChange({ status: 'uploading' });
    const result = await uploadFile<{ id: string; originalName: string }>(path, file, setProgress);
    if (result.ok) {
      onChange({ id: result.data.id, name: result.data.originalName, status: 'quarantined' });
      if (input.current) input.current.value = '';
    } else {
      onChange(image);
      setMessage(result.error.message);
    }
  }

  const uploading = image.status === 'uploading';
  const status = {
    empty: 'Görsel eklenmedi.',
    removed: 'Kaydedildiğinde bu görsel kaldırılacak.',
    uploading: 'Yükleniyor',
    quarantined: 'Güvenlik taraması bekleniyor.',
    clean: 'Görsel taramadan geçti.',
    rejected: 'Görsel güvenlik taramasında reddedildi. Başka bir görsel seç.',
    scan_failed: 'Görsel taranamadı. Görseli yeniden yükle ya da seçimi kaldır.',
  }[image.status];

  return (
    <div className="grid min-w-0 gap-2 border-t border-line pt-4">
      <label htmlFor={readOnly ? undefined : id} className="font-semibold">
        {label}
      </label>
      {image.status === 'clean' && (
        <img
          src={'/api/files/' + image.id}
          alt={label + ' ön izlemesi'}
          className="max-h-28 max-w-full object-contain justify-self-start"
        />
      )}
      {'name' in image && image.name && <p className="wrap-anywhere">{image.name}</p>}
      <p id={id + '-durum'} role="status" className="text-ink-soft">
        {status}
      </p>
      {uploading && (
        <progress value={progress} max={100} aria-label={label + ' yükleme ilerlemesi'} className="w-full" />
      )}
      {!readOnly && (
        <>
          <input
            ref={input}
            id={id}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            disabled={uploading}
            aria-describedby={id + '-durum'}
            className="w-full min-w-0 rounded-control border border-field bg-surface px-3 py-2 file:mr-3 file:border-0 file:bg-ground file:px-2 file:py-1 file:font-semibold"
          />
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="quiet"
              pending={uploading}
              pendingLabel="Yükleniyor"
              onClick={upload}
            >
              Yükle
            </Button>
            {message && image.status === 'quarantined' && (
              <Button
                type="button"
                variant="quiet"
                onClick={() => {
                  setMessage('');
                  setCheck(check + 1);
                }}
              >
                Durumu denetle
              </Button>
            )}
            {'id' in image && (
              <Button
                type="button"
                variant="quiet"
                onClick={() => {
                  setMessage('');
                  if (input.current) input.current.value = '';
                  onChange({ status: 'removed' });
                }}
              >
                Görseli kaldır
              </Button>
            )}
          </div>
        </>
      )}
      {(message || error) && <Notice tone="danger">{error ?? message}</Notice>}
    </div>
  );
}
