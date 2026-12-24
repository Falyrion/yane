import { boxTransformed } from '@/features/editor-whiteboard/items/transform'
import { tenth } from '@/features/editor-whiteboard/model/geometry'
import { BOX_ANCHORS } from '@/features/editor-whiteboard/items/types'
import { defaultFontFamily } from '@/shared/theme/defaultFont'
import type { BoardItem, ItemType } from '@/features/editor-whiteboard/items/types'

// A text label. `text` may hold newlines but never wraps, x/y is its top-left, and
// w/h is the box measured when it was last edited. Its colour is the `stroke` field,
// as on other items. It's edited through an HTML <textarea> placed over the canvas, so the two
// have to agree on font and line height.

export const TEXT_LINE_HEIGHT = 1.2
export const DEFAULT_FONT_SIZE = 20
export const UNSET_FONT_SIZE = 16 // what a label without a font size is drawn at

const LEGIBLE_PX = 5 // below this on-screen size, a line is drawn as a bar
const MIN_FONT_SIZE = 6
const ESTIMATED_CHAR_WIDTH = 0.55 // where no canvas exists to measure with

const fontSizeOf = (item: BoardItem) => (typeof item.fontSize === 'number' ? item.fontSize : UNSET_FONT_SIZE)

export const textFontSize = fontSizeOf
const fontName = (fontSize: number) => `${fontSize}px ${boardFontFamily()}`

// Kept here, since reading it from the page each time a text is drawn is too slow.
let fontFamily: string | undefined
const fontWatchers: (() => void)[] = []

export function boardFontFamily(): string {
  return (fontFamily ??= defaultFontFamily())
}

// Registers something worked out from the font, to be forgotten when the font changes.
export function onBoardFontChanged(forget: () => void): void {
  fontWatchers.push(forget)
}

// The theme's font is different now, or it finished loading, so what was measured in the
// one before no longer holds.
export function refreshBoardFont(): void {
  fontFamily = defaultFontFamily()
  fontCentre = undefined
  for (const forget of fontWatchers) forget()
}

let measurer: OffscreenCanvasRenderingContext2D | null | undefined

export function measuringContext() {
  if (measurer === undefined) {
    measurer = typeof OffscreenCanvas === 'undefined' ? null : new OffscreenCanvas(1, 1).getContext('2d')
  }
  return measurer
}

// How far below a line's top its baseline sits. A textarea centres the font's own height
// in the line box, so this puts the canvas's text in the same place.
let fontCentre: number | null | undefined // per unit of font size, or null if it can't be measured

export function baselineOffset(fontSize: number, lineHeight = TEXT_LINE_HEIGHT): number {
  if (fontCentre === undefined) {
    const ctx = measuringContext()
    const metrics = ctx && (ctx.font = fontName(100), ctx.measureText('x'))
    fontCentre = metrics ? (metrics.fontBoundingBoxAscent - metrics.fontBoundingBoxDescent) / 100 : null
  }
  return (fontCentre === null ? lineHeight * 0.8 : (lineHeight + fontCentre) / 2) * fontSize
}

function measure(text: string, fontSize: number) {
  const lines = text.split('\n')
  const ctx = measuringContext()
  if (ctx) ctx.font = fontName(fontSize)
  let width = 0
  for (const line of lines) {
    width = Math.max(width, ctx ? ctx.measureText(line).width : line.length * fontSize * ESTIMATED_CHAR_WIDTH)
  }
  return { w: tenth(Math.max(width, 1)), h: tenth(lines.length * fontSize * TEXT_LINE_HEIGHT) }
}

export function makeText(id: string, text: string, x: number, y: number, fontSize: number, color: string): BoardItem {
  return { id, type: 'text', x: tenth(x), y: tenth(y), ...measure(text, fontSize), stroke: color, fontSize, text }
}

// A copy holding different text, with its box measured again.
export function withText(item: BoardItem, text: string): BoardItem {
  return { ...item, text, ...measure(text, fontSizeOf(item)) }
}

export const textType: ItemType = {
  styleGroup: 'text',
  anchors: BOX_ANCHORS,
  gridSnap: 'move',
  localBounds(item) {
    return { x0: item.x, y0: item.y, x1: item.x + item.w, y1: item.y + item.h }
  },
  draw(dc, item) {
    const fontSize = fontSizeOf(item)
    dc.fill(typeof item.stroke === 'string' ? item.stroke : '#888888')
    if (fontSize * dc.zoom < LEGIBLE_PX) {
      dc.ctx.fillRect(item.x, item.y + fontSize * 0.2, item.w, Math.max(item.h - fontSize * 0.4, dc.pixel))
      return
    }
    dc.font(fontName(fontSize))
    const lines = String(item.text ?? '').split('\n')
    const baseline = baselineOffset(fontSize)
    for (let i = 0; i < lines.length; i++) {
      dc.ctx.fillText(lines[i], item.x, item.y + baseline + i * fontSize * TEXT_LINE_HEIGHT)
    }
  },
  hitTest(item, x, y, tolerance) {
    return x >= item.x - tolerance && x <= item.x + item.w + tolerance && y >= item.y - tolerance && y <= item.y + item.h + tolerance
  },
  // One font size, so a stretch in only one direction scales it by the average.
  transformed(item, m) {
    const box = boxTransformed(item, m)
    const scale = Math.sqrt((box.w * box.h) / Math.max(item.w * item.h, 1))
    return { ...box, fontSize: Math.max(MIN_FONT_SIZE, tenth(fontSizeOf(item) * scale)) }
  },
  // Its box is measured from its font size, which may be new.
  restyled(item) {
    return withText(item, String(item.text ?? ''))
  },
}
