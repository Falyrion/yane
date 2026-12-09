import { resolveImageSrc } from '@/features/media'
import type { ImageLoader } from '@/features/editor-whiteboard/renderer/boardImages'
import type { GifLoader } from '@/features/editor-whiteboard/renderer/gifPlayer'

// Loads a page's images through the asset protocol. crossOrigin keeps the board's
// canvases readable, which exporting them needs. The asset protocol allows it, but
// without the attribute a single image would taint every tile it's drawn on.
export function pageImageLoader(pageUuid: string): ImageLoader {
  return async (src, targetWidth) => {
    const image = new Image()
    image.crossOrigin = 'anonymous'
    image.src = await resolveImageSrc(src, pageUuid)
    await image.decode()

    const { naturalWidth, naturalHeight } = image
    const width = targetWidth !== null && targetWidth < naturalWidth ? targetWidth : naturalWidth
    const height = Math.max(1, Math.round((naturalHeight * width) / naturalWidth))
    try {
      const source = await createImageBitmap(image, { resizeWidth: width, resizeHeight: height, resizeQuality: 'medium' })
      return { source, width, height, naturalWidth }
    } catch {
      // An SVG with no size of its own can't become a bitmap, but draws fine as it is.
      return { source: image, width: naturalWidth, height: naturalHeight, naturalWidth }
    }
  }
}

// Whether a stored image is a GIF, which may be animated. Saving keeps a GIF's own
// bytes and extension, so the name says. A blob URL, as in browser dev, never plays.
export const isGifSrc = (src: string) => /\.gif$/i.test(src)

// Loads a GIF's bytes, for playing it, through the same asset protocol as the stills.
export function pageGifLoader(pageUuid: string): GifLoader {
  return async (src) => {
    const response = await fetch(await resolveImageSrc(src, pageUuid))
    if (!response.ok) throw new Error(`could not load ${src}: ${response.status}`)
    return new Uint8Array(await response.arrayBuffer())
  }
}

// How big a file is, for sizing it when it's added. An image that can't be read still
// gets a size, since the save may have kept it, and a box is better than nothing.
export async function imageFileSize(file: File): Promise<{ width: number, height: number }> {
  const url = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    return { width: image.naturalWidth || 800, height: image.naturalHeight || 600 }
  } catch {
    return { width: 800, height: 600 }
  } finally {
    URL.revokeObjectURL(url)
  }
}
