// ---------------------------------------------------------------------------
// Image import processing
// ---------------------------------------------------------------------------
// Turns an imported File into the bytes + extension to persist. Two modes:
//
//   1. prepareOriginalImage: the file as-is (original bytes + original extension).
//   2. prepareOptimizedImage: scaled so the longest edge is ≤ MAX_EDGE px (aspect
//       ratio preserved, never upscaled) and re-encoded as WebP.
//
// The media feature picks the mode from the user's "optimize imported images" setting.
//
// Always kept original (even when optimization is on): SVG (vector, rasterizing
// is wrong) and GIF (often animated, a canvas export would keep only the first
// frame). And any failure (unsupported/corrupt input, or a WebView whose canvas
// can't encode WebP, some WKWebView builds silently emit PNG) falls back to the
// original file, so an image is never lost or mislabelled.

const MAX_EDGE = 2048      // longest side, in px ("2K")
const WEBP_QUALITY = 0.9

// MIME types we never re-encode, vector and (possibly animated) GIF.
const SKIP_MIME = new Set(['image/svg+xml', 'image/gif'])

// Map common image mime types to a file extension. Falls back to the original
// name's extension, then a generic ".img". The asset protocol serves by
// content, so the extension is cosmetic / for external tools, not required for
// rendering.
const EXT_BY_MIME: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/svg+xml': 'svg',
  'image/bmp': 'bmp',
  'image/avif': 'avif',
}

export function extensionFor(file: File): string {
  if (EXT_BY_MIME[file.type]) return EXT_BY_MIME[file.type]
  // Fall back to the original name's extension if it looks sane.
  const fromName = file.name.split('.').pop()
  if (fromName && fromName.length <= 5 && /^[a-z0-9]+$/i.test(fromName)) return fromName.toLowerCase()
  return 'img'
}

// The bytes to write to disk plus the extension to use in the filename.
export interface PreparedImage {
  bytes: Uint8Array
  ext: string
}

// The file unchanged, original bytes, original extension.
export async function prepareOriginalImage(file: File): Promise<PreparedImage> {
  return { bytes: new Uint8Array(await file.arrayBuffer()), ext: extensionFor(file) }
}

// Shrink so the longest edge is ≤ MAX_EDGE, preserving aspect ratio. Never
// enlarges a smaller image.
function targetSize(width: number, height: number): { width: number, height: number } {
  const longest = Math.max(width, height)
  if (longest <= MAX_EDGE) return { width, height }
  const scale = MAX_EDGE / longest
  return { width: Math.round(width * scale), height: Math.round(height * scale) }
}

// Encode a canvas to a WebP blob (null if the WebView can't produce one).
function canvasToWebp(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob), 'image/webp', WEBP_QUALITY))
}

// Scale down + convert to WebP. Falls back to the original file for skipped types
// (SVG/GIF) and on any decode/encode failure.
export async function prepareOptimizedImage(file: File): Promise<PreparedImage> {
  if (SKIP_MIME.has(file.type)) return prepareOriginalImage(file)

  try {
    // Decode to a bitmap, honouring EXIF orientation so rotated photos aren't
    // drawn sideways.
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
    const { width, height } = targetSize(bitmap.width, bitmap.height)

    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) {
      bitmap.close()
      return prepareOriginalImage(file)
    }
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(bitmap, 0, 0, width, height)
    bitmap.close()

    const blob = await canvasToWebp(canvas)
    
    // A WebView that can't encode WebP returns null or a non-webp blob (e.g. a
    // PNG). Don't mislabel it, keep the original instead.
    if (!blob || blob.type !== 'image/webp') return prepareOriginalImage(file)

    return { bytes: new Uint8Array(await blob.arrayBuffer()), ext: 'webp' }
  } catch {
    return prepareOriginalImage(file)
  }
}
