// The height of an HTML embed block, shared by the node (HtmlBlock) and its view
// (EditorHtmlBlock).

// The height a new block starts at, and the smallest a drag can shrink it to (px).
export const HTML_BLOCK_DEFAULT_HEIGHT = 400
export const HTML_BLOCK_MIN_HEIGHT = 80

// A stored height as a whole number of pixels, at least the minimum. Anything that
// isn't a usable number (missing, garbled, from a hand-edited file) gives the default.
export function htmlBlockHeight(value: unknown): number {
  const height = typeof value === 'string' ? parseInt(value, 10) : value
  if (typeof height !== 'number' || !Number.isFinite(height)) return HTML_BLOCK_DEFAULT_HEIGHT
  return Math.max(HTML_BLOCK_MIN_HEIGHT, Math.round(height))
}
