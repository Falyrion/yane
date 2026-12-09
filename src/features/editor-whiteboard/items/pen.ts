import { ownRotation } from '@/features/editor-whiteboard/items/transform'
import { decodePoints, encodePoints } from '@/features/editor-whiteboard/model/points'
import { applyMatrix, boxOfPoints, distanceToSegment, inflate, tenth } from '@/features/editor-whiteboard/model/geometry'
import type { EncodedPoints } from '@/features/editor-whiteboard/model/points'
import type { BoardItem, ItemStyle, ItemType } from '@/features/editor-whiteboard/items/types'

// A freehand stroke. `pts` holds its points in the compact saved form, and x/y/w/h
// the box around them, so opening a board doesn't have to decode every stroke.
// Decoded points and paths are made on first use and cached against the item,
// so they go away with it. Zoomed out, a stroke is drawn with fewer of its points.
//
// The pen and the highlighter both draw these. A highlighter stroke has its own settings
// and is see-through. That's the same for every highlighter stroke, so it's kept here and
// not saved on each one.

export type StrokeKind = 'pen' | 'highlighter'

// What a stroke is drawn with. Only the pen has a line style.
export type StrokeStyle = Pick<ItemStyle, 'stroke' | 'strokeWidth'> & Partial<ItemStyle>

const DETAIL_STEPS = [1, 4, 16]
const HIGHLIGHTER_OPACITY = 0.4 // any more, and it washes out dark text on a sticky note

interface PenCache {
  points: Float32Array
  paths: (Path2D | undefined)[]
}

const cache = new WeakMap<BoardItem, PenCache>()

function cacheOf(item: BoardItem): PenCache {
  let entry = cache.get(item)
  if (!entry) {
    let points: Float32Array
    try {
      points = decodePoints(item.pts as EncodedPoints)
    } catch {
      // A damaged stroke draws nothing, but stays in the file.
      points = new Float32Array(0)
    }
    entry = { points, paths: [] }
    cache.set(item, entry)
  }
  return entry
}

const detailFor = (zoom: number) => (zoom >= 0.5 ? 0 : zoom >= 0.125 ? 1 : 2)

function pathFor(points: Float32Array, step: number): Path2D {
  const path = new Path2D()
  const count = points.length / 2
  if (count === 0) return path
  path.moveTo(points[0], points[1])
  for (let i = step; i < count; i += step) path.lineTo(points[i * 2], points[i * 2 + 1])
  path.lineTo(points[count * 2 - 2], points[count * 2 - 1])
  return path
}

// A stroke at full detail, curving through the middle of each segment so fast pen
// movement doesn't show corners.
export function smoothPath(points: ArrayLike<number>): Path2D {
  const path = new Path2D()
  const count = points.length / 2
  if (count === 0) return path
  path.moveTo(points[0], points[1])
  for (let i = 1; i < count - 1; i++) {
    const x = points[i * 2]
    const y = points[i * 2 + 1]
    path.quadraticCurveTo(x, y, (x + points[i * 2 + 2]) / 2, (y + points[i * 2 + 3]) / 2)
  }
  path.lineTo(points[count * 2 - 2], points[count * 2 - 1])
  return path
}

const strokeWidthOf = (item: BoardItem) => (typeof item.strokeWidth === 'number' ? item.strokeWidth : 2)

function penFields(points: ArrayLike<number>) {
  const encoded = encodePoints(points)
  const box = boxOfPoints(decodePoints(encoded))
  return { x: tenth(box.x0), y: tenth(box.y0), w: tenth(box.x1 - box.x0), h: tenth(box.y1 - box.y0), pts: encoded }
}

export function makePen(id: string, points: ArrayLike<number>, style: StrokeStyle, kind: StrokeKind = 'pen'): BoardItem {
  return { id, type: kind, ...penFields(points), ...style }
}

export const penType: ItemType = {
  styleGroup: 'pen',
  localBounds(item) {
    return inflate({ x0: item.x, y0: item.y, x1: item.x + item.w, y1: item.y + item.h }, strokeWidthOf(item) / 2)
  },
  draw(dc, item) {
    const { points, paths } = cacheOf(item)
    const detail = detailFor(dc.zoom)
    const path = (paths[detail] ??= detail === 0 ? smoothPath(points) : pathFor(points, DETAIL_STEPS[detail]))
    dc.stroke(typeof item.stroke === 'string' ? item.stroke : '#888888', strokeWidthOf(item), item.lineStyle)
    dc.ctx.stroke(path)
  },
  hitTest(item, x, y, tolerance) {
    const { points } = cacheOf(item)
    const reach = tolerance + strokeWidthOf(item) / 2
    if (points.length === 2) return Math.hypot(x - points[0], y - points[1]) <= reach
    for (let i = 2; i < points.length; i += 2) {
      if (distanceToSegment(x, y, points[i - 2], points[i - 1], points[i], points[i + 1]) <= reach) return true
    }
    return false
  },
  moved(item, dx, dy) {
    const pts = item.pts as EncodedPoints
    return { ...item, x: tenth(item.x + dx), y: tenth(item.y + dy), pts: { o: [tenth(pts.o[0] + dx), tenth(pts.o[1] + dy)], d: pts.d } }
  },
  // The points themselves change, so any transform is exact, and the rotation that
  // was on the item goes into them too.
  transformed(item, m) {
    const points = decodePoints(item.pts as EncodedPoints)
    const turn = ownRotation(item)
    const out = new Array<number>(points.length)
    for (let i = 0; i < points.length; i += 2) {
      let [x, y] = [points[i], points[i + 1]]
      if (turn) [x, y] = applyMatrix(turn, x, y)
      ;[x, y] = applyMatrix(m, x, y)
      out[i] = x
      out[i + 1] = y
    }
    const baked = { ...item, ...penFields(out) }
    delete baked.rotation
    return baked
  },
}

export const highlighterType: ItemType = { ...penType, styleGroup: 'highlighter', opacity: HIGHLIGHTER_OPACITY, clickThrough: true }
