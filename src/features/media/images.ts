import { currentSettings } from '@/features/settings'
import { mediaUrl, storeMedia } from '@/features/media/mediaFiles'
import { prepareOptimizedImage, prepareOriginalImage, type PreparedImage } from '@/features/media/imageProcessing'

// Pasted, dropped and picked images, for notes and whiteboards alike. They are media files
// (see mediaFiles.ts): a page stores only the file's name, `<uuid>.<ext>`, and the URL is
// rebuilt when it's shown.

// External srcs we never own: pasted web-image links and data or blob URLs.
// Everything else (a `<uuid>.<ext>` name) is a ref to a file we manage.
function isExternalSrc(src: string): boolean {
  return /^(https?:|data:|blob:)/i.test(src)
}

// True when `src` is one of our stored image refs, not an external URL.
export function isStoredImageRef(src: string): boolean {
  return src.length > 0 && !isExternalSrc(src)
}

// Optimize (scale to 2K + WebP) or keep the original, per the user's setting. GIFs
// and SVGs always stay original (see imageProcessing.ts).
export function prepareImage(file: File): Promise<PreparedImage> {
  return currentSettings().optimizeImages ? prepareOptimizedImage(file) : prepareOriginalImage(file)
}

// Saves an image as a media file and returns the `<uuid>.<ext>` name to store.
export async function saveImage(file: File): Promise<string> {
  const { bytes, ext } = await prepareImage(file)
  return storeMedia('image', bytes, ext, file.type)
}

// Turns a stored ref into a URL the WebView can load. External srcs pass through
// unchanged.
export async function resolveImageSrc(src: string): Promise<string> {
  if (!isStoredImageRef(src)) return src
  return mediaUrl('image', src)
}
