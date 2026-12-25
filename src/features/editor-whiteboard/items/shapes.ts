import { onBoardFontChanged } from '@/features/editor-whiteboard/items/text'
import { drawWrappedText, wrapLines } from '@/features/editor-whiteboard/items/textLayout'
import { boxTransformed } from '@/features/editor-whiteboard/items/transform'
import { distanceToSegment, inflate, pointInPolygon, tenth } from '@/features/editor-whiteboard/model/geometry'
import { BOX_ANCHORS } from '@/features/editor-whiteboard/items/types'
import type { Box, Matrix } from '@/features/editor-whiteboard/model/geometry'
import type { Anchors, BoardItem, CanvasContext, DrawContext, ItemStyle, ItemType, ResizeLimits } from '@/features/editor-whiteboard/items/types'

// Closed shapes filling their box. Clicks, marquees and the eraser only take one by its
// outline, filled or not, so a shape can frame other items. Writing in it and attaching
// arrows go by all of it.
//
// A shape can hold text, centred in it and wrapped to fit (see "Text in a shape" below).

const strokeWidthOf = (item: BoardItem) => (typeof item.strokeWidth === 'number' ? item.strokeWidth : 2)
const strokeOf = (item: BoardItem) => (typeof item.stroke === 'string' ? item.stroke : '#888888')
const fillOf = (item: BoardItem) => (typeof item.fill === 'string' ? item.fill : null)

// How far from the middle of the outline still counts as on it.
const outlineReach = (item: BoardItem, tolerance: number) => tolerance + strokeWidthOf(item) / 2

// Whether an item is a shape that covers what's under it.
export const isFilledShape = (item: BoardItem): boolean => holdsShapeText(item.type) && fillOf(item) !== null

// Adds points along part of an ellipse, both ends included.
function addArc(points: number[], cx: number, cy: number, rx: number, ry: number, from: number, to: number, steps: number): void {
  for (let i = 0; i <= steps; i++) {
    const angle = from + ((to - from) * i) / steps
    points.push(cx + rx * Math.cos(angle), cy + ry * Math.sin(angle))
  }
}

// A new shape filling the box between two corners, whichever way it was dragged.
export function makeBoxShape(id: string, type: string, x0: number, y0: number, x1: number, y1: number, style: ItemStyle): BoardItem {
  const x = tenth(Math.min(x0, x1))
  const y = tenth(Math.min(y0, y1))
  return { id, type, x, y, w: tenth(Math.abs(x1 - x0)), h: tenth(Math.abs(y1 - y0)), ...style }
}

function boxBounds(item: BoardItem) {
  return inflate({ x0: item.x, y0: item.y, x1: item.x + item.w, y1: item.y + item.h }, strokeWidthOf(item) / 2)
}

function paint(dc: DrawContext, item: BoardItem) {
  const fill = fillOf(item)
  if (fill) {
    dc.fill(fill)
    dc.ctx.fill()
  }
  dc.stroke(strokeOf(item), strokeWidthOf(item), item.lineStyle)
  dc.ctx.stroke()
}

// -----------------------------------------------------------------------
// Text in a shape
//
// `text` is centred in the shape, both ways, and wraps to the width of its text area:
// the part of the box that stays inside the outline. Its size is `fontSize`, and its
// colour `textColor`, or else one that reads on the fill. Like a sticky note, a shape
// with text is never shorter than its text: `minH` is the height it was given, and `h`
// is that or what the text needs, if that's more. Resizing wraps the text again rather
// than stretching it.
//
// It's edited through an HTML <textarea> over the canvas (see BoardCanvas.vue), so the
// two have to agree on the font, the line height and where lines break.
// -----------------------------------------------------------------------

export const SHAPE_FONT_SIZE = 16 // for text in a shape saved without a size
export const SHAPE_FONT_WEIGHT = 500
export const SHAPE_TEXT_LINE_HEIGHT = 1.3
const DARK_TEXT = '#1d1d1f'
const LIGHT_TEXT = '#ffffff'
const MIN_TEXT_WIDTH = 2 // in font sizes: a resize leaves room for a couple of letters

// Where text goes in each kind, as fractions of the box (x0, y0, x1, y1), and how far it
// keeps from that area's edges, in world units. Boxes get padding of their own. The
// others' areas already keep clear of their slanted or curved outlines: an ellipse's is
// the largest box inside it, a triangle's the lower half, a star's its middle.
const TEXT_AREAS: Record<string, { area: readonly [number, number, number, number], padding: number }> = {
  rect: { area: [0, 0, 1, 1], padding: 10 },
  roundedRect: { area: [0, 0, 1, 1], padding: 12 },
  ellipse: { area: [0.146, 0.146, 0.854, 0.854], padding: 4 },
  triangle: { area: [0.25, 0.5, 0.75, 1], padding: 4 },
  diamond: { area: [0.25, 0.25, 0.75, 0.75], padding: 4 },
  hexagon: { area: [0.15, 0.2, 0.85, 0.8], padding: 4 },
  star: { area: [0.38, 0.34, 0.62, 0.61], padding: 2 },
}

// Whether a kind of item can hold text in it this way.
export const holdsShapeText = (type: string): boolean => Object.hasOwn(TEXT_AREAS, type)

export const shapeText = (item: BoardItem): string => (typeof item.text === 'string' ? item.text : '')
export const shapeFontSize = (item: BoardItem): number => (typeof item.fontSize === 'number' ? item.fontSize : SHAPE_FONT_SIZE)
const shapeMinHeight = (item: BoardItem) => (typeof item.minH === 'number' ? item.minH : item.h)

// How wide the text area is in a shape this wide, which is all that wrapping depends on.
function textWidth(type: string, w: number): number {
  const { area, padding } = TEXT_AREAS[type]
  return Math.max((area[2] - area[0]) * w - 2 * padding, 1)
}

// How tall a shape has to be to fit this many lines in its text area.
function heightFor(item: BoardItem, lines: number): number {
  const { area, padding } = TEXT_AREAS[item.type]
  return tenth((lines * shapeFontSize(item) * SHAPE_TEXT_LINE_HEIGHT + 2 * padding) / (area[3] - area[1]))
}

const wrapAt = (item: BoardItem, w: number) => wrapLines(shapeText(item), textWidth(item.type, w), shapeFontSize(item), SHAPE_FONT_WEIGHT)

// The text area, in world units, with its padding taken off.
export function shapeTextArea(item: BoardItem): Box {
  const { area, padding } = TEXT_AREAS[item.type]
  const x0 = item.x + area[0] * item.w + padding
  const y0 = item.y + area[1] * item.h + padding
  return {
    x0,
    y0,
    x1: Math.max(item.x + area[2] * item.w - padding, x0 + 1),
    y1: Math.max(item.y + area[3] * item.h - padding, y0 + 1),
  }
}

// Where lines break only changes with a new item, since items are never changed in place,
// or with a new font, and it's too slow to work out again each time a tile is drawn.
let linesByItem = new WeakMap<BoardItem, string[]>()

onBoardFontChanged(() => {
  linesByItem = new WeakMap()
})

// The lines a shape's text breaks into.
export function shapeTextLines(item: BoardItem): string[] {
  let lines = linesByItem.get(item)
  if (!lines) {
    lines = wrapAt(item, item.w)
    linesByItem.set(item, lines)
  }
  return lines
}

// A copy holding different text, at the height that takes. Without any text, it goes
// back to the height it was given and keeps nothing of the text.
export function withShapeText(item: BoardItem, text: string): BoardItem {
  if (text === '') {
    const out: BoardItem = { ...item, h: shapeMinHeight(item) }
    delete out.text
    delete out.minH
    return out
  }
  const minH = shapeMinHeight(item)
  const out: BoardItem = { ...item, text, minH }
  const lines = wrapAt(out, out.w)
  out.h = Math.max(minH, heightFor(out, lines.length))
  linesByItem.set(out, lines)
  return out
}

// Whether a colour is light enough that dark text reads better on it than white, by
// which of the two has more contrast with it.
function isLight(color: string): boolean {
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color)?.[1]
  if (!hex) return true
  const full = hex.length === 3 ? [...hex].map((c) => c + c).join('') : hex
  const [r, g, b] = [0, 2, 4].map((i) => {
    const channel = parseInt(full.slice(i, i + 2), 16) / 255
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179
}

// The colour a shape's text is drawn in: its own, or one that reads on its fill. On a
// shape with no fill, the text sits on the board, so it takes the theme's text colour.
export function shapeTextColor(item: BoardItem, boardText: string): string {
  if (typeof item.textColor === 'string') return item.textColor
  const fill = fillOf(item)
  if (!fill) return boardText
  return isLight(fill) ? DARK_TEXT : LIGHT_TEXT
}

function paintText(dc: DrawContext, item: BoardItem, lines = shapeTextLines(item)) {
  const fontSize = shapeFontSize(item)
  const area = shapeTextArea(item)
  const height = lines.length * fontSize * SHAPE_TEXT_LINE_HEIGHT
  drawWrappedText(dc, {
    lines,
    fontSize,
    weight: SHAPE_FONT_WEIGHT,
    lineHeight: SHAPE_TEXT_LINE_HEIGHT,
    color: shapeTextColor(item, dc.theme.shapeText),
    x: (area.x0 + area.x1) / 2,
    top: area.y0 + (area.y1 - area.y0 - height) / 2,
    width: area.x1 - area.x0,
    align: 'center',
  })
}

const PLACEHOLDER_OPACITY = 0.5

// A faint hint where the text would go, for a shape with none yet, turned with the shape.
// It's drawn on the overlay while the shape is selected, never on the board.
export function paintShapePlaceholder(dc: DrawContext, item: BoardItem, label: string): void {
  if (!holdsShapeText(item.type) || shapeText(item) !== '' || label === '') return
  const { ctx } = dc
  const lines = wrapLines(label, textWidth(item.type, item.w), shapeFontSize(item), SHAPE_FONT_WEIGHT)
  const base = ctx.getTransform()
  if (item.rotation) {
    const cx = item.x + item.w / 2
    const cy = item.y + item.h / 2
    ctx.translate(cx, cy)
    ctx.rotate((item.rotation * Math.PI) / 180)
    ctx.translate(-cx, -cy)
  }
  ctx.globalAlpha = PLACEHOLDER_OPACITY
  paintText(dc, item, lines)
  ctx.globalAlpha = 1
  ctx.setTransform(base)
}

// A kind of shape, able to hold text. Everything about the text only comes into play
// once it has some: a shape without text resizes, moves and draws as it always has.
function holdingText(type: ItemType): ItemType {
  return {
    ...type,
    reflows: (item) => shapeText(item) !== '',
    draw(dc, item) {
      type.draw(dc, item)
      if (shapeText(item) !== '') paintText(dc, item)
    },
    resizeLimits(item, w): ResizeLimits | null {
      if (shapeText(item) === '') return null
      const minW = (MIN_TEXT_WIDTH * shapeFontSize(item) + 2 * TEXT_AREAS[item.type].padding) / (TEXT_AREAS[item.type].area[2] - TEXT_AREAS[item.type].area[0])
      const needed = heightFor(item, wrapAt(item, Math.max(w, minW)).length)
      return { minW, minH: needed, sameH: Math.max(shapeMinHeight(item), needed) }
    },
    // Moving doesn't change where its lines break.
    moved(item, dx, dy) {
      const out = { ...item, x: tenth(item.x + dx), y: tenth(item.y + dy) }
      const lines = linesByItem.get(item)
      if (lines) linesByItem.set(out, lines)
      return out
    },
    // As a sticky note does: it takes the new box, and its text wraps to fit, however tall
    // that makes it. Dragging a side in and out again ends at the height it started with.
    transformed(item: BoardItem, m: Matrix) {
      const box = boxTransformed(item, m)
      if (shapeText(item) === '') return box
      const lines = box.w === item.w ? shapeTextLines(item) : wrapAt(item, box.w)
      const needed = heightFor(item, lines.length)
      const minH = box.h > needed ? box.h : Math.min(shapeMinHeight(item), box.h)
      const out: BoardItem = { ...box, h: Math.max(box.h, needed), minH }
      linesByItem.set(out, lines)
      return out
    },
    // Its text takes room by its font size, which may be new.
    restyled(item) {
      return shapeText(item) === '' ? item : withShapeText(item, shapeText(item))
    },
  }
}

const rectShape: ItemType = {
  styleGroup: 'shape',
  anchors: BOX_ANCHORS,
  gridSnap: 'moveAndResize',
  localBounds: boxBounds,
  draw(dc, item) {
    dc.ctx.beginPath()
    dc.ctx.rect(item.x, item.y, item.w, item.h)
    paint(dc, item)
  },
  hitTest(item, x, y, tolerance) {
    const reach = outlineReach(item, tolerance)
    return x >= item.x - reach && x <= item.x + item.w + reach && y >= item.y - reach && y <= item.y + item.h + reach
  },
  hitTestOutline(item, x, y, tolerance) {
    const reach = outlineReach(item, tolerance)
    const inside = x > item.x + reach && x < item.x + item.w - reach && y > item.y + reach && y < item.y + item.h - reach
    return !inside && rectShape.hitTest(item, x, y, tolerance)
  },
  outlinePath(item) {
    const { x, y, w, h } = item
    return { points: [x, y, x + w, y, x + w, y + h, x, y + h], strokeWidth: strokeWidthOf(item) }
  },
}

// The corners are the same size on every shape, as with a CSS border-radius, and zoom
// along with the board. Like CSS, a shape too small for them gets half its shorter side
// instead, so the corners never overlap. arcTo and not roundRect, which older system
// webviews don't have. Images with rounded corners use the same.
const CORNER_RADIUS = 16 // world units, like a CSS border-radius in px
const CORNER_STEPS = 6 // straight pieces standing in for a curve in an outlinePath
const ELLIPSE_STEPS = 96
export const cornerRadius = (item: Pick<BoardItem, 'w' | 'h'>) => Math.max(0, Math.min(CORNER_RADIUS, item.w / 2, item.h / 2))

// Adds a box with rounded corners to the current path, as its own closed shape.
export function roundedBoxPath(ctx: CanvasContext, x: number, y: number, w: number, h: number, r: number): void {
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

// How far a point is from a rounded rectangle's outline, negative inside it. Measured from
// the box with its corners cut back to the arcs' centres.
function distanceToRoundedRect(item: BoardItem, x: number, y: number): number {
  const r = cornerRadius(item)
  const dx = Math.abs(x - (item.x + item.w / 2)) - (item.w / 2 - r)
  const dy = Math.abs(y - (item.y + item.h / 2)) - (item.h / 2 - r)
  return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - r
}

const roundedRectShape: ItemType = {
  styleGroup: 'shape',
  anchors: BOX_ANCHORS,
  gridSnap: 'moveAndResize',
  localBounds: boxBounds,
  draw(dc, item) {
    dc.ctx.beginPath()
    roundedBoxPath(dc.ctx, item.x, item.y, item.w, item.h, cornerRadius(item))
    paint(dc, item)
  },
  hitTest(item, x, y, tolerance) {
    return distanceToRoundedRect(item, x, y) <= outlineReach(item, tolerance)
  },
  hitTestOutline(item, x, y, tolerance) {
    return Math.abs(distanceToRoundedRect(item, x, y)) <= outlineReach(item, tolerance)
  },
  outlinePath(item) {
    const { x, y, w, h } = item
    const r = cornerRadius(item)
    const quarter = Math.PI / 2
    const points: number[] = []
    addArc(points, x + r, y + r, r, r, 2 * quarter, 3 * quarter, CORNER_STEPS)
    addArc(points, x + w - r, y + r, r, r, 3 * quarter, 4 * quarter, CORNER_STEPS)
    addArc(points, x + w - r, y + h - r, r, r, 0, quarter, CORNER_STEPS)
    addArc(points, x + r, y + h - r, r, r, quarter, 2 * quarter, CORNER_STEPS)
    return { points, strokeWidth: strokeWidthOf(item) }
  },
}

// Whether a point is in a shape's ellipse, made larger by `grow` on every side.
function inEllipse(item: BoardItem, x: number, y: number, grow: number): boolean {
  const rx = item.w / 2 + grow
  const ry = item.h / 2 + grow
  if (rx <= 0 || ry <= 0) return false
  const dx = (x - (item.x + item.w / 2)) / rx
  const dy = (y - (item.y + item.h / 2)) / ry
  return dx * dx + dy * dy <= 1
}

const ellipseShape: ItemType = {
  styleGroup: 'shape',
  anchors: BOX_ANCHORS,
  gridSnap: 'moveAndResize',
  localBounds: boxBounds,
  draw(dc, item) {
    dc.ctx.beginPath()
    dc.ctx.ellipse(item.x + item.w / 2, item.y + item.h / 2, item.w / 2, item.h / 2, 0, 0, Math.PI * 2)
    paint(dc, item)
  },
  hitTest(item, x, y, tolerance) {
    return inEllipse(item, x, y, outlineReach(item, tolerance))
  },
  hitTestOutline(item, x, y, tolerance) {
    const reach = outlineReach(item, tolerance)
    return inEllipse(item, x, y, reach) && !inEllipse(item, x, y, -reach)
  },
  outlinePath(item) {
    const points: number[] = []
    addArc(points, item.x + item.w / 2, item.y + item.h / 2, item.w / 2, item.h / 2, 0, Math.PI * 2, ELLIPSE_STEPS)
    return { points, strokeWidth: strokeWidthOf(item) }
  },
}

// Vertices as fractions of the box, as [x0, y0, x1, y1, ...].
const TRIANGLE = [0.5, 0, 1, 1, 0, 1]
const DIAMOND = [0.5, 0, 1, 0.5, 0.5, 1, 0, 0.5]
const HEXAGON = [0.25, 0, 0.75, 0, 1, 0.5, 0.75, 1, 0.25, 1, 0, 0.5]
// Five outer points on the box's ellipse, starting at top-centre, with inner points at 40%.
const STAR = Array.from({ length: 5 }).flatMap((_, i) => {
  const outer = -Math.PI / 2 + (i * 2 * Math.PI) / 5
  const inner = outer + Math.PI / 5
  return [
    0.5 + 0.5 * Math.cos(outer), 0.5 + 0.5 * Math.sin(outer),
    0.5 + 0.2 * Math.cos(inner), 0.5 + 0.2 * Math.sin(inner),
  ]
})

// Where a box's side middles aren't on the outline, the anchor moves onto it: halfway
// up a triangle's slanted edges, and onto a star's nearest points. A star's bottom has
// no point, so its anchor is the notch between the two lower ones.
const TRIANGLE_ANCHORS: Anchors = { top: [0.5, 0], right: [0.75, 0.5], bottom: [0.5, 1], left: [0.25, 0.5] }
const STAR_ANCHORS: Anchors = {
  top: [STAR[0], STAR[1]],
  right: [STAR[4], STAR[5]],
  bottom: [STAR[10], STAR[11]],
  left: [STAR[16], STAR[17]],
}

function polygonShape(fractions: number[], anchors: Anchors = BOX_ANCHORS): ItemType {
  const vertices = (item: BoardItem) => {
    const out = new Array<number>(fractions.length)
    for (let i = 0; i < fractions.length; i += 2) {
      out[i] = item.x + fractions[i] * item.w
      out[i + 1] = item.y + fractions[i + 1] * item.h
    }
    return out
  }
  const isOnOutline = (item: BoardItem, x: number, y: number, tolerance: number) => {
    const points = vertices(item)
    const reach = outlineReach(item, tolerance)
    const n = points.length
    for (let i = 0; i < n; i += 2) {
      const j = (i + 2) % n
      if (distanceToSegment(x, y, points[i], points[i + 1], points[j], points[j + 1]) <= reach) return true
    }
    return false
  }

  return {
    styleGroup: 'shape',
    anchors,
    gridSnap: 'moveAndResize',
    localBounds: boxBounds,
    draw(dc, item) {
      const points = vertices(item)
      dc.ctx.beginPath()
      dc.ctx.moveTo(points[0], points[1])
      for (let i = 2; i < points.length; i += 2) dc.ctx.lineTo(points[i], points[i + 1])
      dc.ctx.closePath()
      paint(dc, item)
    },
    hitTest(item, x, y, tolerance) {
      return pointInPolygon(x, y, vertices(item)) || isOnOutline(item, x, y, tolerance)
    },
    hitTestOutline: isOnOutline,
    outlinePath: (item) => ({ points: vertices(item), strokeWidth: strokeWidthOf(item) }),
  }
}

export const rectType = holdingText(rectShape)
export const roundedRectType = holdingText(roundedRectShape)
export const ellipseType = holdingText(ellipseShape)
export const triangleType = holdingText(polygonShape(TRIANGLE, TRIANGLE_ANCHORS))
export const diamondType = holdingText(polygonShape(DIAMOND))
export const hexagonType = holdingText(polygonShape(HEXAGON))
export const starType = holdingText(polygonShape(STAR, STAR_ANCHORS))
