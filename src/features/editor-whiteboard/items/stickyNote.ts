import { baselineOffset, boardFontFamily, measuringContext, onBoardFontChanged } from '@/features/editor-whiteboard/items/text'
import { boxTransformed } from '@/features/editor-whiteboard/items/transform'
import { inflate, tenth } from '@/features/editor-whiteboard/model/geometry'
import { BOX_ANCHORS } from '@/features/editor-whiteboard/items/types'
import type { BoardItem, CanvasContext, ItemType } from '@/features/editor-whiteboard/items/types'

// A coloured sheet of paper with wrapped text on it. Its colour is the `fill` field, and
// its text's size is `fontSize`, which resizing leaves alone: that only changes where
// lines break. `minH` is the height it was given, and `h` is that or what its text takes,
// if that's more. So it grows with what's written on it, and goes back when that's gone.
//
// `tilt` turns only the paper, by a small angle picked when it's placed. It's kept apart
// from `rotation`, which would turn the text and the selection box along with it, and
// which a sticky note doesn't have.
//
// It's edited through an HTML <textarea> over the canvas, as a text label is, so the two
// have to agree on the font, the line height and where lines break.

export const STICKY_NOTE_COLORS = ['#f2d675', '#f3b3c6', '#a9dfb6', '#a8cdf5', '#c9bdf5'] // yellow, pink, green, blue, lilac
export const STICKY_NOTE_TEXT_COLOR = '#1d1d1f'
export const STICKY_NOTE_LINE_HEIGHT = 1.38
export const STICKY_NOTE_FONT_WEIGHT = 500
export const STICKY_NOTE_FONT_SIZE = 15 // for a new one, and one saved without a size
export const STICKY_NOTE_PADDING = 14
export const STICKY_NOTE_CORNER = 3
// Two shadows, as paper casts: a soft, deep one that lifts it off the board, and a
// tight one along its edges that keeps it from looking like it floats.
export const STICKY_NOTE_SHADOW_OFFSET = 8
export const STICKY_NOTE_SHADOW_BLUR = 22
export const STICKY_NOTE_CONTACT_SHADOW_OFFSET = 1
export const STICKY_NOTE_CONTACT_SHADOW_BLUR = 3

const WIDTH = 180
const HEIGHT = 136
const MIN_WIDTH = 80 // room for most words, without breaking them
const TILTS = [-1, 0, 1] // in degrees
const fontName = (fontSize: number) => `${STICKY_NOTE_FONT_WEIGHT} ${fontSize}px ${boardFontFamily()}`

const SHADOW_ABOVE_PX = 40 // smaller than this on screen, nobody can tell, and blurring costs
const LEGIBLE_PX = 5 // below this on-screen font size, a line is drawn as a bar
const BARS_ABOVE_PX = 2 // and below this, there's only the paper
const ESTIMATED_CHAR_WIDTH = 0.55 // where no canvas exists to measure with

const fillOf = (item: BoardItem) => (typeof item.fill === 'string' ? item.fill : STICKY_NOTE_COLORS[0])

export const stickyNoteColor = fillOf
export const stickyNoteTilt = (item: BoardItem) => (typeof item.tilt === 'number' ? item.tilt : 0)
export const stickyNoteMinHeight = (item: BoardItem) => (typeof item.minH === 'number' ? item.minH : item.h)
export const stickyNoteFontSize = (item: BoardItem) => (typeof item.fontSize === 'number' ? item.fontSize : STICKY_NOTE_FONT_SIZE)

// One of the tilts a new sticky note can have, for a random number from 0 up to 1.
export const tiltFor = (random: number) => TILTS[Math.min(Math.floor(random * TILTS.length), TILTS.length - 1)]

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

function wrapped(text: string, w: number, fontSize: number): string[] {
  const ctx = measuringContext()
  if (ctx) ctx.font = fontName(fontSize)
  const measure = (line: string) => (ctx ? ctx.measureText(line).width : line.length * fontSize * ESTIMATED_CHAR_WIDTH)
  return wrapText(text, Math.max(w - 2 * STICKY_NOTE_PADDING, 1), measure)
}

// How tall this many lines of text are, with the padding around them.
const writtenHeight = (lines: number, fontSize: number) => tenth(lines * fontSize * STICKY_NOTE_LINE_HEIGHT + 2 * STICKY_NOTE_PADDING)

// How tall a sticky note is with this on it, at the least height it was given.
export function stickyNoteHeight(text: string, w: number, minH: number, fontSize = STICKY_NOTE_FONT_SIZE): number {
  return Math.max(minH, writtenHeight(wrapped(text, w, fontSize).length, fontSize))
}

// `x` and `y` are its middle, where it was placed.
export function makeStickyNote(id: string, text: string, x: number, y: number, fill: string, tilt: number, fontSize = STICKY_NOTE_FONT_SIZE): BoardItem {
  const h = stickyNoteHeight(text, WIDTH, HEIGHT, fontSize)
  return { id, type: 'stickyNote', x: tenth(x - WIDTH / 2), y: tenth(y - HEIGHT / 2), w: WIDTH, h, minH: HEIGHT, fill, tilt, fontSize, text }
}

// A copy holding different text, at the height that takes.
export function withStickyNoteText(item: BoardItem, text: string): BoardItem {
  return { ...item, text, h: stickyNoteHeight(text, item.w, stickyNoteMinHeight(item), stickyNoteFontSize(item)) }
}

// Where lines break only changes with a new item, since items are never changed in place,
// or with a new font, and it's too slow to work out again each time a tile is drawn.
let linesByItem = new WeakMap<BoardItem, string[]>()

onBoardFontChanged(() => {
  linesByItem = new WeakMap()
})

function linesOf(item: BoardItem): string[] {
  let lines = linesByItem.get(item)
  if (!lines) {
    lines = wrapped(String(item.text ?? ''), item.w, stickyNoteFontSize(item))
    linesByItem.set(item, lines)
  }
  return lines
}

function tracePaper(ctx: CanvasContext, item: BoardItem, r: number) {
  const { x, y, w, h } = item
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

const boxOf = (item: BoardItem) => ({ x0: item.x, y0: item.y, x1: item.x + item.w, y1: item.y + item.h })

export const stickyNoteType: ItemType = {
  styleGroup: 'stickyNote',
  anchors: BOX_ANCHORS,
  gridSnap: 'moveAndResize',
  keepsUpright: true,
  reflows: true,
  resizeLimits(item, w) {
    const width = Math.max(w, MIN_WIDTH)
    const fontSize = stickyNoteFontSize(item)
    const written = writtenHeight(wrapped(String(item.text ?? ''), width, fontSize).length, fontSize)
    return { minW: MIN_WIDTH, minH: written, sameH: Math.max(stickyNoteMinHeight(item), written) }
  },
  localBounds(item) {
    const tilted = (Math.hypot(item.w, item.h) / 2) * Math.sin((Math.abs(stickyNoteTilt(item)) * Math.PI) / 180)
    return inflate(boxOf(item), tilted + STICKY_NOTE_SHADOW_OFFSET + STICKY_NOTE_SHADOW_BLUR)
  },
  outline: boxOf,
  draw(dc, item) {
    const { ctx, zoom } = dc
    const tilt = stickyNoteTilt(item)

    // A path keeps the turn it was traced under, so only the paper gets the tilt.
    const cx = item.x + item.w / 2
    const cy = item.y + item.h / 2
    const angle = (tilt * Math.PI) / 180
    if (tilt) {
      ctx.translate(cx, cy)
      ctx.rotate(angle)
      ctx.translate(-cx, -cy)
    }
    tracePaper(ctx, item, STICKY_NOTE_CORNER)
    if (tilt) {
      ctx.translate(cx, cy)
      ctx.rotate(-angle)
      ctx.translate(-cx, -cy)
    }

    // A canvas's shadow is measured in pixels, whatever the transform.
    const shadow = Math.max(item.w, item.h) * zoom >= SHADOW_ABOVE_PX
    dc.fill(fillOf(item))
    if (shadow) {
      // The paper is filled once under each shadow. Its colour is opaque, so the second
      // fill only adds the tight shadow around its edges.
      ctx.shadowColor = dc.theme.stickyNoteShadow
      ctx.shadowBlur = STICKY_NOTE_SHADOW_BLUR * zoom
      ctx.shadowOffsetY = STICKY_NOTE_SHADOW_OFFSET * zoom
      ctx.fill()
      ctx.shadowBlur = STICKY_NOTE_CONTACT_SHADOW_BLUR * zoom
      ctx.shadowOffsetY = STICKY_NOTE_CONTACT_SHADOW_OFFSET * zoom
    }
    ctx.fill()
    if (shadow) {
      ctx.shadowColor = 'transparent'
      ctx.shadowBlur = 0
      ctx.shadowOffsetY = 0
    }

    const fontSize = stickyNoteFontSize(item)
    const fontPx = fontSize * zoom
    if (fontPx < BARS_ABOVE_PX) return
    const lines = linesOf(item)
    const x = item.x + STICKY_NOTE_PADDING
    const top = item.y + STICKY_NOTE_PADDING
    const lineHeight = fontSize * STICKY_NOTE_LINE_HEIGHT
    dc.fill(STICKY_NOTE_TEXT_COLOR)
    if (fontPx < LEGIBLE_PX) {
      const room = item.w - 2 * STICKY_NOTE_PADDING
      for (let i = 0; i < lines.length; i++) {
        const width = Math.min(lines[i].length * fontSize * ESTIMATED_CHAR_WIDTH, room)
        ctx.fillRect(x, top + i * lineHeight + lineHeight * 0.25, width, Math.max(lineHeight * 0.5, dc.pixel))
      }
      return
    }
    dc.font(fontName(fontSize))
    const baseline = baselineOffset(fontSize, STICKY_NOTE_LINE_HEIGHT)
    for (let i = 0; i < lines.length; i++) {
      ctx.fillText(lines[i], x, top + baseline + i * lineHeight)
    }
  },
  hitTest(item, x, y, tolerance) {
    return x >= item.x - tolerance && x <= item.x + item.w + tolerance && y >= item.y - tolerance && y <= item.y + item.h + tolerance
  },
  // Moving doesn't change where its lines break.
  moved(item, dx, dy) {
    const out = { ...item, x: tenth(item.x + dx), y: tenth(item.y + dy) }
    const lines = linesByItem.get(item)
    if (lines) linesByItem.set(out, lines)
    return out
  },
  // It takes the new box, and its text wraps to fit, however tall that makes it. A box
  // too short for the text isn't a height anyone asked for, unless it's lower than the
  // one it had. So dragging a side in and out again ends at the height it started with.
  transformed(item, m) {
    const box = boxTransformed(item, m)
    const w = Math.max(box.w, MIN_WIDTH)
    const fontSize = stickyNoteFontSize(item)
    const lines = w === item.w ? linesOf(item) : wrapped(String(item.text ?? ''), w, fontSize)
    const written = writtenHeight(lines.length, fontSize)
    const minH = box.h > written ? box.h : Math.min(stickyNoteMinHeight(item), box.h)
    const out: BoardItem = { ...box, w, h: Math.max(box.h, written), minH }
    delete out.rotation
    linesByItem.set(out, lines)
    return out
  },
  // Its text wraps and takes room by its font size, which may be new.
  restyled(item) {
    return withStickyNoteText(item, String(item.text ?? ''))
  },
}
