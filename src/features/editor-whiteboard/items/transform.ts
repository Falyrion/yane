import { applyMatrix, tenth } from '@/features/editor-whiteboard/model/geometry'
import type { Matrix } from '@/features/editor-whiteboard/model/geometry'
import type { BoardItem } from '@/features/editor-whiteboard/items/types'

const MIN_SIZE = 1

// Bakes a transform into an item that is only a box: its centre follows the matrix,
// and its own two axes give its new size and rotation. A group turned and stretched
// at once would skew a rotated box, which a box can't hold, so that part is dropped.
export function boxTransformed(item: BoardItem, m: Matrix): BoardItem {
  const angle = ((item.rotation ?? 0) * Math.PI) / 180
  const cos = Math.cos(angle)
  const sin = Math.sin(angle)
  const [cx, cy] = applyMatrix(m, item.x + item.w / 2, item.y + item.h / 2)

  const axisX = [m.a * cos + m.c * sin, m.b * cos + m.d * sin]
  const axisY = [m.a * -sin + m.c * cos, m.b * -sin + m.d * cos]
  const w = Math.max(item.w * Math.hypot(axisX[0], axisX[1]), MIN_SIZE)
  const h = Math.max(item.h * Math.hypot(axisY[0], axisY[1]), MIN_SIZE)
  const degrees = tenth((Math.atan2(axisX[1], axisX[0]) * 180) / Math.PI)

  const out: BoardItem = { ...item, x: tenth(cx - w / 2), y: tenth(cy - h / 2), w: tenth(w), h: tenth(h) }
  if (degrees === 0) delete out.rotation
  else out.rotation = degrees
  return out
}

// The matrix that turns an item by its own rotation, for kinds that bake it into
// their points.
export function ownRotation(item: BoardItem): Matrix | null {
  if (!item.rotation) return null
  const angle = (item.rotation * Math.PI) / 180
  const cos = Math.cos(angle)
  const sin = Math.sin(angle)
  const cx = item.x + item.w / 2
  const cy = item.y + item.h / 2
  return { a: cos, b: sin, c: -sin, d: cos, e: cx - cx * cos + cy * sin, f: cy - cx * sin - cy * cos }
}
