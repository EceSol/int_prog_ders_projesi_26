'use client';

import { saveGameSchema } from '@gamejam/shared';
import { SaveForm } from '@/components/save-form';
import { Field, TextArea } from '@/components/ui';
import { api } from '@/lib/api';
import type { GameView } from '@/lib/server-api';

/**
 * Oyun kaydı: ad, açıklama, nasıl oynanır, motor, tür ve teknolojiler. Takımın bütün etkin üyeleri aynı kaydı
 * düzenler. Son tarihten sonra kutular kilitlidir (API de yazmayı reddeder).
 */
export function GameForm({
  eventId,
  game,
  readOnly,
}: {
  eventId: string;
  game: GameView | null;
  readOnly: boolean;
}) {
  return (
    <SaveForm
      schema={saveGameSchema}
      readOnly={readOnly}
      resetKey={game ? JSON.stringify(game) : 'yeni'}
      submitLabel={game ? 'Kaydet' : 'Oyun kaydını oluştur'}
      pendingLabel="Kaydediliyor"
      send={(body) => api(`/events/${eventId}/game`, { method: 'PUT', body })}
    >
      {(errors) => (
        <>
          <Field
            name="title"
            label="Oyunun adı"
            autoComplete="off"
            defaultValue={game?.title ?? ''}
            error={errors.title}
          />
          <TextArea
            name="description"
            label="Açıklama"
            hint="Oyunun ne olduğunu ve hikâyesini birkaç cümleyle anlat."
            rows={5}
            defaultValue={game?.description ?? ''}
            error={errors.description}
          />
          <TextArea
            name="instructions"
            label="Nasıl oynanır"
            hint="Kontroller ve oyunun amacı: ok tuşları, fare, hedef gibi."
            rows={4}
            defaultValue={game?.instructions ?? ''}
            error={errors.instructions}
          />
          <div className="grid gap-5 sm:grid-cols-2">
            <Field
              name="genre"
              label="Tür"
              hint="Örneğin bulmaca, platform, macera."
              autoComplete="off"
              defaultValue={game?.genre ?? ''}
              error={errors.genre}
            />
            <Field
              name="engine"
              label="Oyun motoru"
              hint="Örneğin Unity, Godot, Phaser."
              autoComplete="off"
              defaultValue={game?.engine ?? ''}
              error={errors.engine}
            />
          </div>
          <Field
            name="technologies"
            label="Teknolojiler"
            hint="Virgülle ayır: TypeScript, Aseprite, Blender."
            autoComplete="off"
            defaultValue={game?.technologies.join(', ') ?? ''}
            error={errors.technologies}
          />
          <div className="grid gap-5 sm:grid-cols-2">
            <Field
              name="videoUrl"
              label="Tanıtım videosu bağlantısı"
              hint="https ile başlayan adres; isteğe bağlı."
              type="url"
              autoComplete="off"
              defaultValue={game?.videoUrl ?? ''}
              error={errors.videoUrl}
            />
            <Field
              name="sourceUrl"
              label="Kaynak kod bağlantısı"
              hint="https ile başlayan adres; isteğe bağlı."
              type="url"
              autoComplete="off"
              defaultValue={game?.sourceUrl ?? ''}
              error={errors.sourceUrl}
            />
          </div>
        </>
      )}
    </SaveForm>
  );
}
