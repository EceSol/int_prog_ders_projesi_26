import { MAX_GAME_BUILD_MB, MEDIA_PHOTO_MAX_BYTES, type FilePurpose } from '@gamejam/shared';

/** Dosyanın gerçek türü: istemcinin söylediği MIME türüne ya da uzantıya değil, ilk baytlara bakılır. */
export type FileKind = 'pdf' | 'png' | 'jpeg' | 'webp' | 'zip';

const KINDS: Record<
  FileKind,
  { mimeType: string; extensions: readonly string[]; matches: (head: Buffer) => boolean }
> = {
  pdf: { mimeType: 'application/pdf', extensions: ['pdf'], matches: (b) => startsWith(b, 0, '%PDF-') },
  png: {
    mimeType: 'image/png',
    extensions: ['png'],
    matches: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  },
  jpeg: {
    mimeType: 'image/jpeg',
    extensions: ['jpg', 'jpeg'],
    matches: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  },
  webp: {
    mimeType: 'image/webp',
    extensions: ['webp'],
    matches: (b) => startsWith(b, 0, 'RIFF') && startsWith(b, 8, 'WEBP'),
  },
  // Yalnızca dolu bir zip'in başlangıç imzası; içeriğin ne olduğunu oyun zip'ini açan kod denetler.
  zip: { mimeType: 'application/zip', extensions: ['zip'], matches: (b) => startsWith(b, 0, 'PK\x03\x04') },
};

const MB = 1024 * 1024;

export interface FileRule {
  maxBytes: number;
  kinds: readonly FileKind[];
  /**
   * private: yalnızca yetkili uçtan · public: etkinlik yayındayken herkese ·
   * games: oyun zip'i; genel indirme yollarından hiç sunulmaz, açılıp oyun yolundan (/oyunlar) sunulur
   */
  area: 'private' | 'public' | 'games';
}

const eventImage = { maxBytes: 5 * MB, kinds: ['png', 'jpeg', 'webp'], area: 'public' } as const;

/** Yükleme amacına göre kurallar. Burada olmayan amaçla dosya yüklenemez. */
export const FILE_RULES = {
  transcript: { maxBytes: 10 * MB, kinds: ['pdf', 'png', 'jpeg'], area: 'private' },
  theme_image: eventImage,
  sponsor_logo: eventImage,
  game_image: { maxBytes: 5 * MB, kinds: ['png', 'jpeg', 'webp'], area: 'public' },
  /** HTML5 oyun zip'i. Genel indirme yolundan sunulmaz: açılıp oyun yolundan (/oyunlar/…) sunulur. */
  game_build: { maxBytes: MAX_GAME_BUILD_MB * MB, kinds: ['zip'], area: 'games' },
  // Eğitim materyali etkinlik üyelerine açılır; indirme yetkisi eğitim modülündedir (private alan).
  training_material: { maxBytes: 20 * MB, kinds: ['pdf', 'png', 'jpeg', 'webp'], area: 'private' },
  media_photo: { maxBytes: MEDIA_PHOTO_MAX_BYTES, kinds: ['png', 'jpeg', 'webp'], area: 'private' },
  team_logo: { maxBytes: 2 * MB, kinds: ['png', 'jpeg', 'webp'], area: 'public' },
} as const satisfies Partial<Record<FilePurpose, FileRule>>;

export type UploadPurpose = keyof typeof FILE_RULES;

/** Bilinen türlerden hangisiyle başlıyor? Hiçbiri değilse undefined. */
export function detectKind(content: Buffer): FileKind | undefined {
  return (Object.keys(KINDS) as FileKind[]).find((kind) => KINDS[kind].matches(content));
}

export const mimeTypeOf = (kind: FileKind) => KINDS[kind].mimeType;

export function extensionMatches(kind: FileKind, fileName: string): boolean {
  const extension = fileName.toLowerCase().split('.').pop() ?? '';
  return KINDS[kind].extensions.includes(extension);
}

/**
 * Ekranda gösterilecek ad. Diskte bu ad hiç kullanılmaz (dosya rastgele bir anahtarla saklanır);
 * yine de yol ayıracı, kontrol karakteri ve aşırı uzunluk temizlenir.
 */
export function safeFileName(name: string): string {
  const base = name.normalize('NFC').split(/[\\/]/).pop() ?? '';
  const cleaned = [...base]
    .filter((char) => /[\p{L}\p{N} ._()-]/u.test(char))
    .join('')
    .replace(/\s+/g, ' ')
    .replace(/^[.\s]+/, '')
    .trim();
  if (!cleaned) return 'dosya';
  if (cleaned.length <= 120) return cleaned;
  const dot = cleaned.lastIndexOf('.');
  const extension = dot > 0 ? cleaned.slice(dot) : '';
  return cleaned.slice(0, 120 - extension.length) + extension;
}

function startsWith(buffer: Buffer, offset: number, text: string) {
  return buffer.subarray(offset, offset + text.length).toString('latin1') === text;
}

export const gameBuildLimit = (configuredBytes: number) =>
  Math.min(configuredBytes, FILE_RULES.game_build.maxBytes);
