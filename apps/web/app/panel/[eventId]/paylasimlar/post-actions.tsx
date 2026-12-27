'use client';

import {
  MEDIA_PHOTO_LIMIT,
  MEDIA_PHOTO_MAX_BYTES,
  MEDIA_PHOTOS_TOTAL_BYTES,
  mediaCreateSchema,
  mediaPostSchema,
  toList,
  type MediaPost,
} from '@gamejam/shared';
import { useState } from 'react';
import { z } from 'zod';
import { ActionForm } from '@/components/action-form';
import { OrderedPicker } from '@/components/ordered-picker';
import { SaveForm } from '@/components/save-form';
import { Field, Select, TextArea } from '@/components/ui';
import { api } from '@/lib/api';
import type { MediaOptions } from '@/lib/media';

const createFormSchema = mediaCreateSchema.extend({
  taggedUserIds: z.preprocess(toList, mediaCreateSchema.shape.taggedUserIds),
});
const optionsFor = (list: { id: string; name: string }[]) =>
  list.map(({ id, name }) => ({ value: id, label: name }));

function PostFields({
  errors,
  teams,
  post,
}: {
  errors: Record<string, string>;
  teams: MediaOptions['teams'];
  post?: MediaPost;
}) {
  return (
    <>
      <TextArea
        name="description"
        label="Açıklama"
        maxLength={3000}
        required
        error={errors.description}
        defaultValue={post?.description}
      />
      <div className="grid min-w-0 gap-4 sm:grid-cols-2">
        <Field
          name="album"
          label="Albüm"
          maxLength={80}
          error={errors.album}
          defaultValue={post?.album ?? ''}
        />
        <Select
          name="teamId"
          label="Etiketlenen takım"
          options={optionsFor(teams)}
          placeholder="Takım seçilmedi"
          error={errors.teamId}
          defaultValue={post?.teamId ?? ''}
        />
      </div>
      <Select
        name="visibility"
        label="Görünürlük"
        options={[
          { value: 'event', label: 'Etkinliğe özel' },
          { value: 'public', label: 'Herkese açık' },
        ]}
        defaultValue={post?.visibility ?? 'event'}
        error={errors.visibility}
        hint="Herkese açık gönderiler organizatör onayından sonra yayımlanır."
      />
      {!post?.photoCount && (
        <Field
          name="videoUrl"
          label="Video bağlantısı"
          type="url"
          maxLength={500}
          hint="YouTube veya Vimeo bağlantısı. Video seçersen fotoğraf ekleme."
          defaultValue={post?.videoUrl ?? ''}
          error={errors.videoUrl}
        />
      )}
    </>
  );
}

export function NewPost({ path, options }: { path: string; options: MediaOptions }) {
  const [photos, setPhotos] = useState<File[]>([]);
  const [revision, setRevision] = useState(0);
  return (
    <details className="min-w-0 rounded-control border border-line bg-surface p-4">
      <summary className="cursor-pointer font-semibold">Yeni gönderi</summary>
      <div className="mt-4">
        <SaveForm
          schema={createFormSchema}
          resetKey={String(revision)}
          submitLabel="Gönderiyi paylaş"
          savedMessage="Gönderi paylaşıldı."
          onSaved={() => {
            setPhotos([]);
            setRevision((value) => value + 1);
          }}
          send={(input) => {
            const issue =
              photos.length > MEDIA_PHOTO_LIMIT
                ? 'En fazla 6 fotoğraf ekle.'
                : photos.some(({ size }) => size === 0 || size > MEDIA_PHOTO_MAX_BYTES)
                  ? 'Her fotoğraf 5 MB veya daha küçük olmalı.'
                  : photos.reduce((bytes, photo) => bytes + photo.size, 0) > MEDIA_PHOTOS_TOTAL_BYTES
                    ? 'Fotoğrafların toplam boyutu 9 MB veya daha küçük olmalı.'
                    : photos.length && input.videoUrl
                      ? 'Bir video bağlantısı veya fotoğraf ekle.'
                      : undefined;
            if (issue)
              return Promise.resolve({
                ok: false,
                error: { code: 'VALIDATION_FAILED', message: issue, fields: { photos: issue } },
              });
            if (!photos.length) return api(path, { method: 'POST', body: input });
            const form = new FormData();
            form.append('data', JSON.stringify(input));
            for (const photo of photos) form.append('photos', photo);
            return api(path, { method: 'POST', body: form });
          }}
        >
          {(errors) => (
            <>
              <PostFields errors={errors} teams={options.teams} />
              <Field
                name="photos"
                label="Fotoğraflar"
                type="file"
                multiple
                accept="image/png,image/jpeg,image/webp"
                hint="En fazla 6 PNG, JPEG veya WebP. Fotoğraf başına 5 MB, toplam 9 MB."
                error={errors.photos}
                onChange={(event) => setPhotos(Array.from(event.currentTarget.files ?? []))}
                className="file:mr-2 file:max-w-full file:py-2"
              />
              <OrderedPicker
                name="taggedUserIds"
                label="Etiketlenen kişiler"
                options={optionsFor(options.people)}
                initial={[]}
                error={errors.taggedUserIds}
              />
            </>
          )}
        </SaveForm>
      </div>
    </details>
  );
}

export function EditPost({
  path,
  post,
  teams,
}: {
  path: string;
  post: MediaPost;
  teams: MediaOptions['teams'];
}) {
  return (
    <details className="min-w-0 rounded-control border border-line p-3">
      <summary className="cursor-pointer font-semibold">Gönderiyi düzenle</summary>
      <div className="mt-3 grid gap-4">
        <SaveForm schema={mediaPostSchema} send={(body) => api(path, { method: 'PATCH', body })}>
          {(errors) => <PostFields errors={errors} teams={teams} post={post} />}
        </SaveForm>
        <ActionForm
          label="Gönderiyi sil"
          variant="danger"
          request={() => ({
            path,
            method: 'DELETE',
            confirm: 'Bu gönderi silinsin mi?',
          })}
        />
      </div>
    </details>
  );
}

export function PostInteraction({ path, post }: { path: string; post: MediaPost }) {
  return (
    <>
      <ActionForm
        label={post.liked ? 'Beğeniyi kaldır' : 'Beğen'}
        request={() => ({
          path: path + '/like',
          method: post.liked ? 'DELETE' : 'POST',
        })}
      />
      <ActionForm
        label="Yorum ekle"
        reset
        request={(form) => ({
          path: path + '/comments',
          method: 'POST',
          body: { body: form.get('body') },
        })}
      >
        <TextArea name="body" label="Yorum" rows={2} maxLength={1000} required />
      </ActionForm>
      {post.reported ? (
        <p className="text-sm text-ink-soft">Bu gönderiyi bildirdin.</p>
      ) : (
        <details className="min-w-0 rounded-control border border-line p-3">
          <summary className="cursor-pointer font-semibold">Uygunsuz içerik bildir</summary>
          <div className="mt-3">
            <ReasonAction
              path={path + '/reports'}
              label="Bildirimi gönder"
              reasonLabel="Bildirim gerekçesi"
            />
          </div>
        </details>
      )}
    </>
  );
}

export function ReasonAction({
  path,
  label,
  reasonLabel,
  choices,
}: {
  path: string;
  label: string;
  reasonLabel: string;
  choices?: { value: string; label: string }[];
}) {
  return (
    <ActionForm
      label={label}
      reset
      request={(form) => ({
        path,
        method: 'POST',
        body: { reason: form.get('reason'), action: form.get('action') ?? undefined },
      })}
    >
      {choices && <Select name="action" label="Karar" options={choices} />}
      <TextArea name="reason" label={reasonLabel} rows={2} minLength={5} maxLength={500} required />
    </ActionForm>
  );
}

export function RemoveMediaItem({ path, label }: { path: string; label: string }) {
  return <ActionForm label={label} request={() => ({ path, method: 'DELETE' })} />;
}
