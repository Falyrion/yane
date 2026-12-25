// A rectangle in world units.
export interface Box {
  x0: number
  y0: number
  x1: number
  y1: number
}

// A 2D affine transform, as in a canvas: x' = ax + cy + e, y' = bx + dy + f.
export interface Matrix {
  a: number
  b: number
  c: number
  d: number
  e: number
  f: number
}

export function applyMatrix(m: Matrix, x: number, y: number): [number, number] {
  return [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f]
}

// To a tenth of a unit, the precision everything on a board is stored in.
export function tenth(value: number): number {
  return Math.round(value * 10) / 10
}

// The box around a list of [x0, y0, x1, y1, ...] points.
export function boxOfPoints(points: ArrayLike<number>): Box {
  const box: Box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity }
  for (let i = 0; i < points.length; i += 2) {
    if (points[i] < box.x0) box.x0 = points[i]
    if (points[i] > box.x1) box.x1 = points[i]
    if (points[i + 1] < box.y0) box.y0 = points[i + 1]
    if (points[i + 1] > box.y1) box.y1 = points[i + 1]
  }
  return box
}

export function boxesMeet(a: Box, b: Box): boolean {
  return a.x0 <= b.x1 && a.x1 >= b.x0 && a.y0 <= b.y1 && a.y1 >= b.y0
}

export function inflate(box: Box, by: number): Box {
  return { x0: box.x0 - by, y0: box.y0 - by, x1: box.x1 + by, y1: box.y1 + by }
}

// The box around a box turned by `degrees` about its centre.
export function rotatedBox(box: Box, degrees: number): Box {
  const angle = (degrees * Math.PI) / 180
  const cos = Math.abs(Math.cos(angle))
  const sin = Math.abs(Math.sin(angle))
  const cx = (box.x0 + box.x1) / 2
  const cy = (box.y0 + box.y1) / 2
  const halfW = (box.x1 - box.x0) / 2
  const halfH = (box.y1 - box.y0) / 2
  const reachX = halfW * cos + halfH * sin
  const reachY = halfW * sin + halfH * cos
  return { x0: cx - reachX, y0: cy - reachY, x1: cx + reachX, y1: cy + reachY }
}

// Whether any of the segment a-b is in a box.
export function segmentMeetsBox(ax: number, ay: number, bx: number, by: number, box: Box): boolean {
  // The part of the segment between the box's sides, then between its top and bottom too.
  let from = 0
  let to = 1
  for (const [start, along, low, high] of [[ax, bx - ax, box.x0, box.x1], [ay, by - ay, box.y0, box.y1]]) {
    if (along === 0) {
      if (start < low || start > high) return false
      continue
    }
    const t0 = (low - start) / along
    const t1 = (high - start) / along
    from = Math.max(from, Math.min(t0, t1))
    to = Math.min(to, Math.max(t0, t1))
  }
  return from <= to
}

// Distance from a point to the segment a-b.
export function distanceToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax
  const dy = by - ay
  const lengthSq = dx * dx + dy * dy
  const t = lengthSq === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lengthSq))
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy))
}

// Whether a point is inside a closed polygon of [x0, y0, x1, y1, ...] vertices.
export function pointInPolygon(px: number, py: number, vertices: ArrayLike<number>): boolean {
  let inside = false
  const n = vertices.length
  for (let i = 0, j = n - 2; i < n; j = i, i += 2) {
    const yi = vertices[i + 1]
    const yj = vertices[j + 1]
    if (yi > py === yj > py) continue
    const crossing = vertices[i] + ((py - yi) / (yj - yi)) * (vertices[j] - vertices[i])
    if (px < crossing) inside = !inside
  }
  return inside
}
