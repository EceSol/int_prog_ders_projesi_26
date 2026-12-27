import { and, eq, isNull, sql, type SQL } from 'drizzle-orm';
import sharp from 'sharp';
import type { Tx } from '../../db/client.js';
import { files, mediaPhotos, mediaPosts, storageUsage } from '../../db/schema/index.js';
import type { FileStorage } from '../files/file-storage.js';

/** Yeni telefonların 24 megapiksellik (5712 × 4284) fotoğrafları da sığar. */
const MAX_INPUT_PIXELS = 40_000_000;

export async function mediaPhotoVariants(input: Buffer) {
  const photo = sharp(input, { limitInputPixels: MAX_INPUT_PIXELS, failOn: 'error' }).autoOrient();
  const resize = (size: number) =>
    photo
      .clone()
      .resize(size, size, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 82 })
      .toBuffer({ resolveWithObject: true });
  // Sharp varsayılan olarak EXIF, GPS, XMP ve diğer girdi metaverilerini çıktıya taşımaz.
  const medium = await resize(1200);
  const small = await resize(480);
  return { medium, small };
}

/** Koşula uyan gönderi fotoğraflarının ham dosyasını ve kopyalarını siler, kullanılan alanı sahibine geri verir. */
export async function removeMediaPhotos(tx: Tx, storage: FileStorage, where: SQL | undefined) {
  const photos = await tx
    .select({
      id: files.id,
      eventId: files.eventId,
      storageKey: files.storageKey,
      ownerId: files.ownerId,
      size: files.sizeBytes,
      smallKey: mediaPhotos.smallKey,
      mediumKey: mediaPhotos.mediumKey,
    })
    .from(mediaPhotos)
    .innerJoin(mediaPosts, eq(mediaPhotos.postId, mediaPosts.id))
    .innerJoin(files, eq(mediaPhotos.fileId, files.id))
    .where(and(isNull(files.deletedAt), where));
  for (const photo of photos) {
    await storage.remove(photo.storageKey);
    await storage.remove(photo.smallKey);
    await storage.remove(photo.mediumKey);
    await tx
      .update(storageUsage)
      .set({ usedBytes: sql`greatest(${storageUsage.usedBytes} - ${photo.size}, 0)` })
      .where(and(eq(storageUsage.eventId, photo.eventId), eq(storageUsage.userId, photo.ownerId)));
    await tx
      .update(files)
      .set({ deletedAt: sql`now()`, originalName: 'silindi.webp' })
      .where(eq(files.id, photo.id));
  }
  return photos.length;
}
