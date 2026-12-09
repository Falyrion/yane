import { ownRotation } from '@/features/editor-whiteboard/items/transform'
import { applyMatrix, boxOfPoints, distanceToSegment, inflate, tenth } from '@/features/editor-whiteboard/model/geometry'
import type { AnchorSide, BoardItem, CanvasContext, ItemStyle, ItemType } from '@/features/editor-whiteboard/items/types'

// A connector between two points, stored absolute as [x0, y0, x1, y1] with x/y/w/h the
// box around them. The types differ only in their arrowheads.
//
// Either end can be linked to another item's anchor, in startLink and endLink. The
// points are still saved, so everything that reads a connector works the same, and an
// end whose item is gone just stays where it was. Keeping the points in step with the
// linked items is the job of tools/links.ts.
//
// One linked at both ends also has a curve: the two control points of a Bézier curve
// between its ends, as [x0, y0, x1, y1], saved so that drawing needs no other item. It
// goes when anything about its ends changes, and tools/links.ts works out a new one.

const HEAD_SPREAD = 0.54 // how far each arm of a head leans off the line, in radians
const END_GAP = 6 // between an attached end and its anchor, past the line's own width
const MAX_GAP_SHARE = 0.25 // of the connector's length, so a short one keeps something to draw
const CURVE_HIT_STEPS = 32 // how many straight pieces a curve counts as for hit tests

const strokeWidthOf = (item: BoardItem) => (typeof item.strokeWidth === 'number' ? item.strokeWidth : 2)

// How long each arm of a head is. Thicker lines need longer arms, or the V fills in.
const headSizeOf = (item: BoardItem) => 10 + 2 * strokeWidthOf(item)

function endsOf(item: BoardItem): [number, number, number, number] {
  const points = item.points
  if (Array.isArray(points) && points.length >= 4) return [points[0], points[1], points[2], points[3]]
  return [item.x, item.y, item.x + item.w, item.y + item.h]
}

// The control points of a curved connector, or null for a straight one.
export function curveOf(item: BoardItem): number[] | null {
  const curve = item.curve
  return Array.isArray(curve) && curve.length === 4 && curve.every(Number.isFinite) ? curve : null
}

// A copy with this curve, or straight. One that's already straight comes back as is.
export function withCurve(item: BoardItem, curve: number[] | null): BoardItem {
  if (curve) return { ...item, curve }
  if (!('curve' in item)) return item
  const out: BoardItem = { ...item }
  delete out.curve
  return out
}

function distanceToCurve(px: number, py: number, ends: number[], curve: number[]): number {
  const [x0, y0, x1, y1] = ends
  const [cx0, cy0, cx1, cy1] = curve
  const at = (t: number, a: number, b: number, c: number, d: number) => {
    const s = 1 - t
    return s * s * s * a + 3 * s * s * t * b + 3 * s * t * t * c + t * t * t * d
  }
  let nearest = Infinity
  let lastX = x0
  let lastY = y0
  for (let i = 1; i <= CURVE_HIT_STEPS; i++) {
    const t = i / CURVE_HIT_STEPS
    const x = at(t, x0, cx0, cx1, x1)
    const y = at(t, y0, cy0, cy1, y1)
    nearest = Math.min(nearest, distanceToSegment(px, py, lastX, lastY, x, y))
    lastX = x
    lastY = y
  }
  return nearest
}

// A point moved `distance` towards another. Along a curve's control point, the curve
// keeps coming in the same way.
function pulledBack(x: number, y: number, towardsX: number, towardsY: number, distance: number): [number, number] {
  const length = Math.hypot(towardsX - x, towardsY - y)
  if (length === 0) return [x, y]
  return [x + ((towardsX - x) / length) * distance, y + ((towardsY - y) / length) * distance]
}

// Adds an open V to the current path: from one arm's end, to the tip, to the other's.
function addHead(ctx: CanvasContext, tipX: number, tipY: number, fromX: number, fromY: number, size: number) {
  const back = Math.atan2(fromY - tipY, fromX - tipX)
  ctx.moveTo(tipX + size * Math.cos(back + HEAD_SPREAD), tipY + size * Math.sin(back + HEAD_SPREAD))
  ctx.lineTo(tipX, tipY)
  ctx.lineTo(tipX + size * Math.cos(back - HEAD_SPREAD), tipY + size * Math.sin(back - HEAD_SPREAD))
}

export function isConnector(item: BoardItem): boolean {
  return item.type === 'line' || item.type === 'arrow' || item.type === 'doubleArrow'
}

export function makeConnector(id: string, type: string, x0: number, y0: number, x1: number, y1: number, style: ItemStyle): BoardItem {
  return { id, type, ...connectorFields(x0, y0, x1, y1), ...style }
}

function connectorFields(x0: number, y0: number, x1: number, y1: number) {
  const points = [tenth(x0), tenth(y0), tenth(x1), tenth(y1)]
  const box = boxOfPoints(points)
  return { x: box.x0, y: box.y0, w: tenth(box.x1 - box.x0), h: tenth(box.y1 - box.y0), points }
}

// The connector's two ends, as drawn.
export function connectorEnds(item: BoardItem): [number, number, number, number] {
  return endsOf(item)
}

export type ConnectorEnd = 'start' | 'end'

// Which anchor of which item one end of a connector is attached to.
export interface ArrowLink {
  id: string
  anchor: AnchorSide
}

const LINK_FIELD = { start: 'startLink', end: 'endLink' } as const
const SIDES = new Set<unknown>(['top', 'right', 'bottom', 'left'])

// What one end is attached to. A link that doesn't make sense counts as none.
export function linkOf(item: BoardItem, end: ConnectorEnd): ArrowLink | null {
  const link = item[LINK_FIELD[end]] as Partial<ArrowLink> | null | undefined
  return link && typeof link.id === 'string' && SIDES.has(link.anchor) ? (link as ArrowLink) : null
}

// A copy with one end attached to something else, or to nothing.
export function withLink(item: BoardItem, end: ConnectorEnd, link: ArrowLink | null): BoardItem {
  const out: BoardItem = { ...item }
  if (link) {
    out[LINK_FIELD[end]] = link
  } else {
    delete out[LINK_FIELD[end]]
    delete out.curve
  }
  return out
}

// Whether either end is attached to one of these items.
export function linksToAny(item: BoardItem, ids: { has(id: string): boolean }): boolean {
  const start = linkOf(item, 'start')
  if (start && ids.has(start.id)) return true
  const end = linkOf(item, 'end')
  return !!end && ids.has(end.id)
}

// A copy that's attached to nothing.
export function withoutLinks(item: BoardItem): BoardItem {
  return withLink(withLink(item, 'start', null), 'end', null)
}

// A copy with its links moved over to the copies of those items, and let go of any
// item that wasn't copied. Only connectors have links, so anything else comes back as is.
export function withLinksRenamed(item: BoardItem, ids: Map<string, string>): BoardItem {
  if (!isConnector(item)) return item
  let out = item
  for (const end of ['start', 'end'] as const) {
    const link = linkOf(item, end)
    if (!link) continue
    const id = ids.get(link.id)
    out = withLink(out, end, id ? { id, anchor: link.anchor } : null)
  }
  return out
}

// A copy with one end somewhere else.
export function withEnd(item: BoardItem, end: ConnectorEnd, x: number, y: number): BoardItem {
  const [x0, y0, x1, y1] = endsOf(item)
  const fields = end === 'start' ? connectorFields(x, y, x1, y1) : connectorFields(x0, y0, x, y)
  return withCurve({ ...item, ...fields }, null)
}

function connectorType(headAtStart: boolean, headAtEnd: boolean): ItemType {
  return {
    styleGroup: 'connector',
    localBounds(item) {
      // A curve never leaves the shape around its ends and control points.
      const curve = curveOf(item)
      const box = curve
        ? boxOfPoints([...endsOf(item), ...curve])
        : { x0: item.x, y0: item.y, x1: item.x + item.w, y1: item.y + item.h }
      const heads = headAtStart || headAtEnd ? headSizeOf(item) : 0
      return inflate(box, strokeWidthOf(item) / 2 + heads)
    },
    draw(dc, item) {
      const [x0, y0, x1, y1] = endsOf(item)
      const color = typeof item.stroke === 'string' ? item.stroke : '#888888'
      const width = strokeWidthOf(item)
      const curve = curveOf(item)
      // A curve arrives along its control point, so a head points the way it comes in.
      const startFromX = curve ? curve[0] : x1
      const startFromY = curve ? curve[1] : y1
      const endFromX = curve ? curve[2] : x0
      const endFromY = curve ? curve[3] : y0

      // An end stops short of the item it's attached to, with or without a head. Only
      // what's drawn changes: the saved end stays on the anchor.
      const gap = Math.min(END_GAP + width / 2, Math.hypot(x1 - x0, y1 - y0) * MAX_GAP_SHARE)
      const [sx, sy] = linkOf(item, 'start') ? pulledBack(x0, y0, startFromX, startFromY, gap) : [x0, y0]
      const [ex, ey] = linkOf(item, 'end') ? pulledBack(x1, y1, endFromX, endFromY, gap) : [x1, y1]

      dc.stroke(color, width, item.lineStyle)
      dc.ctx.beginPath()
      dc.ctx.moveTo(sx, sy)
      if (curve) dc.ctx.bezierCurveTo(curve[0], curve[1], curve[2], curve[3], ex, ey)
      else dc.ctx.lineTo(ex, ey)
      dc.ctx.stroke()
      if (!headAtStart && !headAtEnd) return

      // Heads stay solid on a dashed line, and a short connector's share its length.
      const room = Math.hypot(ex - sx, ey - sy) / (headAtStart && headAtEnd ? 2 : 1)
      const size = Math.min(headSizeOf(item), room)
      dc.stroke(color, width)
      dc.ctx.beginPath()
      if (headAtStart) addHead(dc.ctx, sx, sy, startFromX, startFromY, size)
      if (headAtEnd) addHead(dc.ctx, ex, ey, endFromX, endFromY, size)
      dc.ctx.stroke()
    },
    hitTest(item, x, y, tolerance) {
      const ends = endsOf(item)
      const curve = curveOf(item)
      const distance = curve ? distanceToCurve(x, y, ends, curve) : distanceToSegment(x, y, ...ends)
      return distance <= tolerance + strokeWidthOf(item) / 2
    },
    moved(item, dx, dy) {
      const [x0, y0, x1, y1] = endsOf(item)
      const curve = curveOf(item)
      const moved = { ...item, ...connectorFields(x0 + dx, y0 + dy, x1 + dx, y1 + dy) }
      if (!curve) return moved
      return withCurve(moved, [curve[0] + dx, curve[1] + dy, curve[2] + dx, curve[3] + dy].map(tenth))
    },
    transformed(item, m) {
      const turn = ownRotation(item)
      const baked = (x: number, y: number) => {
        const [tx, ty] = turn ? applyMatrix(turn, x, y) : [x, y]
        return applyMatrix(m, tx, ty)
      }
      const ends = endsOf(item)
      const curve = curveOf(item)
      const out: BoardItem = { ...item, ...connectorFields(...baked(ends[0], ends[1]), ...baked(ends[2], ends[3])) }
      delete out.rotation
      if (!curve) return out
      return withCurve(out, [...baked(curve[0], curve[1]), ...baked(curve[2], curve[3])].map(tenth))
    },
  }
}

export const lineType = connectorType(false, false)
export const arrowType = connectorType(false, true)
export const doubleArrowType = connectorType(true, true)
