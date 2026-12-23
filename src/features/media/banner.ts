import { prepareImage } from '@/features/media/images'
import { mediaUrl, storeMedia } from '@/features/media/mediaFiles'

// A note's banner (cover) image. It is an image like any other (see mediaFiles.ts), which
// the page names as its banner (see setPageMeta). The format follows the "optimize
// imported images" setting: PNG/JPG/AVIF become WebP when it's on, GIFs always keep their
// bytes (and animation). SVG isn't accepted.
//
// Replacing or removing a banner leaves the old file to the workspace store, which deletes
// it once no page has used it for a while.

// What the picker offers, and what's accepted from it. The picker's filter is only
// a hint (its "All files" option still allows anything), so files are checked again.
export const BANNER_ACCEPT = 'image/png,image/jpeg,image/webp,image/avif,image/gif'
const BANNER_TYPES = new Set(BANNER_ACCEPT.split(','))

export function isBannerFile(file: File): boolean {
  return BANNER_TYPES.has(file.type)
}

// Saves `file` as an image for a banner and returns its file name, for the page to name as
// its banner. Throws when the image couldn't be stored.
export async function saveBanner(file: File): Promise<string> {
  const { bytes, ext } = await prepareImage(file)
  return storeMedia('image', bytes, ext, file.type)
}

// The URL the WebView loads a banner from.
export function resolveBannerSrc(file: string): Promise<string> {
  return mediaUrl('image', file)
}
