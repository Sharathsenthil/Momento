import path from 'path';

const IMAGE_MIME_PREFIXES = ['image/'];
const IMAGE_EXTENSIONS = new Set([
  'jpg',
  'jpeg',
  'png',
  'heic',
  'heif',
  'webp',
  'tiff',
  'tif',
  'bmp',
  'gif',
  'dng',
  'cr2',
  'cr3',
  'nef',
  'arw',
  'orf',
  'rw2',
  'raf',
  'pef',
  'srw',
]);

const VIDEO_MIME_PREFIXES = ['video/'];
const VIDEO_EXTENSIONS = new Set([
  'mp4',
  'mov',
  'avi',
  'mkv',
  'm4v',
  'webm',
  '3gp',
  'mts',
  'm2ts',
  'wmv',
]);

export function classifyDriveMedia(
  mimeType: string | undefined | null,
  fileName: string,
): { mediaType: 'image' | 'video'; extension: string } | null {
  const ext = path.extname(fileName).replace(/^\./, '').toLowerCase();
  const mime = (mimeType || '').toLowerCase();

  if (mime === 'application/vnd.google-apps.folder') {
    return null;
  }

  if (IMAGE_EXTENSIONS.has(ext) || IMAGE_MIME_PREFIXES.some((p) => mime.startsWith(p))) {
    return {
      mediaType: 'image',
      extension: ext || mime.split('/')[1] || 'jpg',
    };
  }

  if (VIDEO_EXTENSIONS.has(ext) || VIDEO_MIME_PREFIXES.some((p) => mime.startsWith(p))) {
    return {
      mediaType: 'video',
      extension: ext || mime.split('/')[1] || 'mp4',
    };
  }

  return null;
}

export function buildDriveMediaMimeFilter(): string[] {
  return [
    'image/jpeg',
    'image/png',
    'image/heic',
    'image/heif',
    'image/webp',
    'image/tiff',
    'image/bmp',
    'image/gif',
    'image/x-adobe-dng',
    'image/x-canon-cr2',
    'image/x-nikon-nef',
    'image/x-sony-arw',
    'video/mp4',
    'video/quicktime',
    'video/x-msvideo',
    'video/x-matroska',
    'video/x-m4v',
    'video/webm',
  ];
}
