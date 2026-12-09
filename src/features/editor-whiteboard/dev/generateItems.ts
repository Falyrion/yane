import { STICKY_NOTE_COLORS } from '@/features/editor-whiteboard/items/stickyNote'
import { encodePoints } from '@/features/editor-whiteboard/model/points'
import type { BoardItem } from '@/features/editor-whiteboard/items/types'

// Generates a repeatable test board for checking the engine at size, since the same
// count and seed give the same items. They're placed in clusters, as on a real board,
// and spread over more space as the count grows, so density stays the same.
// scale 1 is the target: 50,000 items and about 2 million pen points.

function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const COLORS = ['#e8590c', '#4dabf7', '#51cf66', '#fcc419', '#cc5de8', '#ff6b6b', '#22b8cf', '#adb5bd']
const FILLS = [undefined, undefined, undefined, '#5c4d1a', '#1c4a6e', '#1e5631', '#6e2c2c', '#47327a']
const WORDS = ['roadmap', 'idea', 'review', 'ship', 'risk', 'user', 'flow', 'draft', 'todo', 'why', 'next', 'api', 'data', 'sketch']
const BOX_TYPES = ['roundedRect', 'roundedRect', 'rect', 'rect', 'ellipse', 'ellipse', 'triangle', 'diamond', 'hexagon', 'star']
const LINE_TYPES = ['line', 'arrow', 'doubleArrow']

// Images are drawn from `imageSrcs`, which are files the caller has saved to the page.
export function generateItems(scale: number, imageSrcs: string[], seed = 42): BoardItem[] {
  const r = random(seed)
  const gauss = () => (r() + r() + r() + r() - 2) / 0.816 // close enough to normal
  const pick = <T>(list: T[]) => list[Math.floor(r() * list.length)]

  const side = Math.sqrt(scale)
  const worldW = 200000 * side
  const worldH = 150000 * side
  const clusters = Array.from({ length: Math.max(8, Math.round(400 * scale)) }, () => ({
    x: worldW * (0.05 + 0.9 * r()),
    y: worldH * (0.05 + 0.9 * r()),
    spread: 500 + r() * 1500,
  }))
  const dense = { x: worldW * 0.5, y: worldH * 0.5, spread: 700 } // the worst spot to zoom into
  const place = () => {
    const cluster = r() < 0.05 ? dense : pick(clusters)
    return [cluster.x + gauss() * cluster.spread, cluster.y + gauss() * cluster.spread]
  }

  const items: Omit<BoardItem, 'id'>[] = []

  for (let i = 0; i < Math.round(10000 * scale); i++) {
    const [startX, startY] = place()
    const count = Math.max(8, Math.round(200 * (0.2 + 1.6 * r())))
    const points = new Array<number>(count * 2)
    // A wandering line with momentum, about 3 world units per sample like real input.
    let x = startX
    let y = startY
    let angle = r() * Math.PI * 2
    let turn = 0
    let x0 = x
    let y0 = y
    let x1 = x
    let y1 = y
    for (let p = 0; p < count; p++) {
      turn = turn * 0.9 + (r() - 0.5) * 0.25
      angle += turn
      x += Math.cos(angle) * 3
      y += Math.sin(angle) * 3
      points[p * 2] = x
      points[p * 2 + 1] = y
      if (x < x0) x0 = x
      if (y < y0) y0 = y
      if (x > x1) x1 = x
      if (y > y1) y1 = y
    }
    items.push({ type: 'pen', x: x0, y: y0, w: x1 - x0, h: y1 - y0, stroke: pick(COLORS), strokeWidth: 2 + r() * 3, pts: encodePoints(points) })
  }

  for (let i = 0; i < Math.round(19500 * scale); i++) {
    const [x, y] = place()
    const item: Omit<BoardItem, 'id'> = { type: pick(BOX_TYPES), x, y, w: 40 + r() * 360, h: 30 + r() * 240, stroke: pick(COLORS), strokeWidth: 1 + r() * 3 }
    const fill = pick(FILLS)
    if (fill) item.fill = fill
    if (r() < 0.1) item.rotation = r() * 360
    if (r() < 0.1) item.lineStyle = pick(['dashed', 'dotted'])
    items.push(item)
  }

  for (let i = 0; i < Math.round(12500 * scale); i++) {
    const [x, y] = place()
    const dx = (r() - 0.5) * 600
    const dy = (r() - 0.5) * 600
    items.push({
      type: pick(LINE_TYPES),
      x: Math.min(x, x + dx),
      y: Math.min(y, y + dy),
      w: Math.abs(dx),
      h: Math.abs(dy),
      points: [x, y, x + dx, y + dy],
      stroke: pick(COLORS),
      strokeWidth: 1 + r() * 2,
    })
  }

  for (let i = 0; i < Math.round(5000 * scale); i++) {
    const [x, y] = place()
    const fontSize = 12 + Math.floor(r() * 3) * 6
    const text = Array.from({ length: 1 + Math.floor(r() * 4) }, () => pick(WORDS)).join(' ')
    items.push({ type: 'text', x, y, w: text.length * fontSize * 0.55, h: fontSize * 1.2, stroke: '#e9ecef', fontSize, text })
  }

  for (let i = 0; i < Math.round(2500 * scale); i++) {
    const [x, y] = place()
    const text = Array.from({ length: 2 + Math.floor(r() * 6) }, () => pick(WORDS)).join(' ')
    items.push({ type: 'stickyNote', x, y, w: 180, h: 136, fill: pick(STICKY_NOTE_COLORS), tilt: pick([-1, 0, 1]), text })
  }

  for (let i = 0; i < Math.round(500 * scale); i++) {
    const [x, y] = place()
    const w = 300 + r() * 500
    items.push({ type: 'image', x, y, w, h: w * 0.75, src: imageSrcs[i % imageSrcs.length] })
  }

  // Shuffled, so z-order doesn't line up with kind or place.
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1))
    const swap = items[i]
    items[i] = items[j]
    items[j] = swap
  }
  return items.map((item) => roundFields({ ...item, id: crypto.randomUUID() } as BoardItem))
}

// To a tenth of a unit, as points are stored.
function roundFields(item: BoardItem): BoardItem {
  const tenth = (value: number) => Math.round(value * 10) / 10
  item.x = tenth(item.x)
  item.y = tenth(item.y)
  item.w = tenth(item.w)
  item.h = tenth(item.h)
  if (typeof item.strokeWidth === 'number') item.strokeWidth = tenth(item.strokeWidth)
  if (typeof item.rotation === 'number') item.rotation = tenth(item.rotation)
  if (Array.isArray(item.points)) item.points = item.points.map(tenth)
  return item
}
