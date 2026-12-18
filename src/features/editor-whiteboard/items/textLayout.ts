import { baselineOffset, boardFontFamily, measuringContext } from '@/features/editor-whiteboard/items/text'
import type { DrawContext } from '@/features/editor-whiteboard/items/types'

// Wrapped text inside a box, as on sticky notes and in shapes. Both are edited through an
// HTML <textarea> over the canvas, so where lines break here has to match where the
// textarea breaks them, at the same font, width and line height.

const LEGIBLE_PX = 5 // below this on-screen font size, a line is drawn as a bar
const BARS_ABOVE_PX = 2 // and below this, nothing is drawn
export const ESTIMATED_CHAR_WIDTH = 0.55 // where no canvas exists to measure with

export const wrappedFontName = (fontSize: number, weight: number) => `${weight} ${fontSize}px ${boardFontFamily()}`

// Breaks text into lines no wider than `width`, as a textarea does: after spaces and
// hyphens, with spaces at the end of a line not counting, and in the middle of a word
// only if that word doesn't fit on a line of its own.
export function wrapText(text: string, width: number, measure: (line: string) => number): string[] {
  const lines: string[] = []
  for (const paragraph of text.split('\n')) {
    let line = ''
    for (const piece of paragraph.match(/\s+|[^\s-]+-*|-+/g) ?? []) {
      if (measure((line + piece).trimEnd()) <= width) {
        line += piece
        continue
      }
      if (line) lines.push(line)
      line = ''
      for (const char of piece) {
        if (line && measure(line + char) > width) {
          lines.push(line)
          line = ''
        }
        line += char
      }
    }
    lines.push(line)
  }
  return lines
}

// The lines text breaks into at this width, measured in the board's font.
export function wrapLines(text: string, width: number, fontSize: number, weight: number): string[] {
  const ctx = measuringContext()
  if (ctx) ctx.font = wrappedFontName(fontSize, weight)
  const measure = (line: string) => (ctx ? ctx.measureText(line).width : line.length * fontSize * ESTIMATED_CHAR_WIDTH)
  return wrapText(text, Math.max(width, 1), measure)
}

export interface WrappedText {
  lines: string[]
  fontSize: number
  weight: number
  lineHeight: number // as a multiple of the font size
  color: string
  // Where the lines go: their left edge, or their middle when centred.
  x: number
  top: number
  width: number // the room the lines were wrapped to
  align: 'left' | 'center'
}

// Paints wrapped lines. Zoomed far out, a line too small to read is a bar of its length,
// and smaller still, nothing at all.
export function drawWrappedText(dc: DrawContext, text: WrappedText): void {
  const { ctx, zoom } = dc
  const { lines, fontSize, weight, lineHeight, color, x, top, width, align } = text
  const fontPx = fontSize * zoom
  if (fontPx < BARS_ABOVE_PX) return
  const step = fontSize * lineHeight
  dc.fill(color)
  if (fontPx < LEGIBLE_PX) {
    for (let i = 0; i < lines.length; i++) {
      const length = Math.min(lines[i].trimEnd().length * fontSize * ESTIMATED_CHAR_WIDTH, width)
      const left = align === 'center' ? x - length / 2 : x
      ctx.fillRect(left, top + i * step + step * 0.25, length, Math.max(step * 0.5, dc.pixel))
    }
    return
  }
  dc.font(wrappedFontName(fontSize, weight))
  const baseline = baselineOffset(fontSize, lineHeight)
  if (align === 'center') ctx.textAlign = 'center'
  for (let i = 0; i < lines.length; i++) {
    ctx.fillText(align === 'center' ? lines[i].trimEnd() : lines[i], x, top + baseline + i * step)
  }
  if (align === 'center') ctx.textAlign = 'start'
}
