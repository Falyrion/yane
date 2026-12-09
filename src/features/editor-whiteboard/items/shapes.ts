import { distanceToSegment, inflate, pointInPolygon, tenth } from '@/features/editor-whiteboard/model/geometry'
import { BOX_ANCHORS } from '@/features/editor-whiteboard/items/types'
import type { Anchors, BoardItem, CanvasContext, DrawContext, ItemStyle, ItemType } from '@/features/editor-whiteboard/items/types'

// Closed shapes filling their box. A click anywhere inside counts, not only on the
// stroke, and an unfilled one still shows only its outline.

const strokeWidthOf = (item: BoardItem) => (typeof item.strokeWidth === 'number' ? item.strokeWidth : 2)
const strokeOf = (item: BoardItem) => (typeof item.stroke === 'string' ? item.stroke : '#888888')
const fillOf = (item: BoardItem) => (typeof item.fill === 'string' ? item.fill : null)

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

export const rectType: ItemType = {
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
    const reach = tolerance + strokeWidthOf(item) / 2
    return x >= item.x - reach && x <= item.x + item.w + reach && y >= item.y - reach && y <= item.y + item.h + reach
  },
}

// The corners are the same size on every shape, as with a CSS border-radius, and zoom
// along with the board. Like CSS, a shape too small for them gets half its shorter side
// instead, so the corners never overlap. arcTo and not roundRect, which older system
// webviews don't have. Images with rounded corners use the same.
const CORNER_RADIUS = 16 // world units, like a CSS border-radius in px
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

export const roundedRectType: ItemType = {
  styleGroup: 'shape',
  anchors: BOX_ANCHORS,
  gridSnap: 'moveAndResize',
  localBounds: boxBounds,
  draw(dc, item) {
    dc.ctx.beginPath()
    roundedBoxPath(dc.ctx, item.x, item.y, item.w, item.h, cornerRadius(item))
    paint(dc, item)
  },
  // Measured from the box with its corners cut back to the arcs' centres.
  hitTest(item, x, y, tolerance) {
    const r = cornerRadius(item)
    const dx = Math.abs(x - (item.x + item.w / 2)) - (item.w / 2 - r)
    const dy = Math.abs(y - (item.y + item.h / 2)) - (item.h / 2 - r)
    return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) <= r + tolerance + strokeWidthOf(item) / 2
  },
}

export const ellipseType: ItemType = {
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
    const reach = tolerance + strokeWidthOf(item) / 2
    const rx = Math.max(item.w / 2 + reach, 1e-6)
    const ry = Math.max(item.h / 2 + reach, 1e-6)
    const dx = (x - (item.x + item.w / 2)) / rx
    const dy = (y - (item.y + item.h / 2)) / ry
    return dx * dx + dy * dy <= 1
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

function polygonType(fractions: number[], anchors: Anchors = BOX_ANCHORS): ItemType {
  const vertices = (item: BoardItem) => {
    const out = new Array<number>(fractions.length)
    for (let i = 0; i < fractions.length; i += 2) {
      out[i] = item.x + fractions[i] * item.w
      out[i + 1] = item.y + fractions[i + 1] * item.h
    }
    return out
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
      const points = vertices(item)
      if (pointInPolygon(x, y, points)) return true
      const reach = tolerance + strokeWidthOf(item) / 2
      const n = points.length
      for (let i = 0; i < n; i += 2) {
        const j = (i + 2) % n
        if (distanceToSegment(x, y, points[i], points[i + 1], points[j], points[j + 1]) <= reach) return true
      }
      return false
    },
  }
}

export const triangleType = polygonType(TRIANGLE, TRIANGLE_ANCHORS)
export const diamondType = polygonType(DIAMOND)
export const hexagonType = polygonType(HEXAGON)
export const starType = polygonType(STAR, STAR_ANCHORS)
