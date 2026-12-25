import { arrowType, doubleArrowType, lineType } from '@/features/editor-whiteboard/items/connector'
import { imageType } from '@/features/editor-whiteboard/items/image'
import { pageReferenceType } from '@/features/editor-whiteboard/items/pageReference'
import { highlighterType, penType } from '@/features/editor-whiteboard/items/pen'
import { diamondType, ellipseType, hexagonType, rectType, roundedRectType, starType, triangleType } from '@/features/editor-whiteboard/items/shapes'
import { stickyNoteType } from '@/features/editor-whiteboard/items/stickyNote'
import { textType } from '@/features/editor-whiteboard/items/text'
import { boxTransformed, ownRotation } from '@/features/editor-whiteboard/items/transform'
import { applyMatrix, boxesMeet, inflate, rotatedBox, segmentMeetsBox, tenth } from '@/features/editor-whiteboard/model/geometry'
import type { Box, Matrix } from '@/features/editor-whiteboard/model/geometry'
import type { AnchorSide, BoardItem, DrawContext, ItemType, ResizeLimits, StyleGroup } from '@/features/editor-whiteboard/items/types'

// Every kind of item a board knows. A new kind is one more entry here.
const ITEM_TYPES: Record<string, ItemType> = {
  pen: penType,
  highlighter: highlighterType,
  roundedRect: roundedRectType,
  rect: rectType,
  ellipse: ellipseType,
  triangle: triangleType,
  diamond: diamondType,
  hexagon: hexagonType,
  star: starType,
  line: lineType,
  arrow: arrowType,
  doubleArrow: doubleArrowType,
  text: textType,
  stickyNote: stickyNoteType,
  image: imageType,
  pageReference: pageReferenceType,
}

const DOT_BELOW_PX = 1.5 // an item smaller than this on screen is drawn as a dot

const isFiniteNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)

function typeOf(item: BoardItem): ItemType | undefined {
  return Object.hasOwn(ITEM_TYPES, item.type) ? ITEM_TYPES[item.type] : undefined
}

// The style group of a kind of item. Drawing tools are named after the kind they draw,
// so this answers for them too, and the other tools have none.
export function styleGroupOf(type: string): StyleGroup | undefined {
  return Object.hasOwn(ITEM_TYPES, type) ? ITEM_TYPES[type].styleGroup : undefined
}

// The world box an item paints into, or null if this build can't work with it: an
// unknown kind, or a damaged one. Such an item is never drawn or touched, but stays
// in the file.
export function itemBounds(item: BoardItem): Box | null {
  if (!item || typeof item !== 'object' || typeof item.id !== 'string') return null
  const type = typeOf(item)
  if (!type) return null
  if (!isFiniteNumber(item.x) || !isFiniteNumber(item.y) || !isFiniteNumber(item.w) || !isFiniteNumber(item.h)) return null
  if (item.w < 0 || item.h < 0) return null
  const bounds = type.localBounds(item)
  return item.rotation ? rotatedBox(bounds, item.rotation) : bounds
}

// What marks an item as selected, or null like itemBounds.
export function itemOutline(item: BoardItem): Box | null {
  const bounds = itemBounds(item)
  return bounds && (typeOf(item)?.outline?.(item) ?? bounds)
}

// Whether an item can be rotated, alone or along with others.
export function canRotate(item: BoardItem): boolean {
  return !typeOf(item)?.keepsUpright
}

// Whether an item can be resized, alone or along with others.
export function canResize(item: BoardItem): boolean {
  return !typeOf(item)?.fixedSize
}

// Whether an item snaps to the grid when moved, on a board that has snapping on.
export function snapsWhenMoved(item: BoardItem): boolean {
  return !!typeOf(item)?.gridSnap
}

// Whether an item snaps to the grid when resized, on a board that has snapping on.
export function snapsWhenResized(item: BoardItem): boolean {
  return typeOf(item)?.gridSnap === 'moveAndResize'
}

// Whether a resize lays an item out again, rather than stretching it.
export function reflowsOnResize(item: BoardItem): boolean {
  const reflows = typeOf(item)?.reflows
  return typeof reflows === 'function' ? reflows(item) : !!reflows
}

// How small a resize can make an item at a given width, or null if it has no limits of its own.
export function resizeLimitsOf(item: BoardItem, w: number): ResizeLimits | null {
  return typeOf(item)?.resizeLimits?.(item, w) ?? null
}

// How see-through a kind of item is, from 0 to 1.
export function opacityOf(type: string): number {
  return (Object.hasOwn(ITEM_TYPES, type) && ITEM_TYPES[type].opacity) || 1
}

// Whether a click on an item goes to what's under it, if there's anything.
export function isClickThrough(item: BoardItem): boolean {
  return !!typeOf(item)?.clickThrough
}

function drawItem(dc: DrawContext, type: ItemType, item: BoardItem) {
  const { ctx, zoom, pixel } = dc
  if (Math.max(item.w, item.h) * zoom < DOT_BELOW_PX) {
    dc.fill(String(item.fill ?? item.stroke ?? '#888888'))
    ctx.fillRect(item.x, item.y, pixel, pixel)
    return
  }

  if (!item.rotation) {
    type.draw(dc, item)
    return
  }
  const cx = item.x + item.w / 2
  const cy = item.y + item.h / 2
  const angle = (item.rotation * Math.PI) / 180
  ctx.translate(cx, cy)
  ctx.rotate(angle)
  ctx.translate(-cx, -cy)
  type.draw(dc, item)
  ctx.translate(cx, cy)
  ctx.rotate(-angle)
  ctx.translate(-cx, -cy)
}

// Paints items, already in z-order. The context must already map world to pixels.
export function drawItems(dc: DrawContext, items: BoardItem[]): void {
  for (const item of items) {
    const type = typeOf(item)
    if (!type) continue
    if (!type.opacity) {
      drawItem(dc, type, item)
      continue
    }
    dc.ctx.globalAlpha = type.opacity
    drawItem(dc, type, item)
    dc.ctx.globalAlpha = 1
  }
}

// A world point in the item's own unrotated frame.
function toItemFrame(item: BoardItem, x: number, y: number): [number, number] {
  if (!item.rotation) return [x, y]
  const cx = item.x + item.w / 2
  const cy = item.y + item.h / 2
  const angle = (-item.rotation * Math.PI) / 180
  const dx = x - cx
  const dy = y - cy
  return [cx + dx * Math.cos(angle) - dy * Math.sin(angle), cy + dx * Math.sin(angle) + dy * Math.cos(angle)]
}

// Whether the world point (x, y) touches an item, within `tolerance` world units.
export function hitTestItem(item: BoardItem, x: number, y: number, tolerance: number): boolean {
  const type = typeOf(item)
  if (!type) return false
  const [localX, localY] = toItemFrame(item, x, y)
  return type.hitTest(item, localX, localY, tolerance)
}

// Whether a click or the eraser at the world point (x, y) is on an item: on its outline,
// for kinds that are only selected there, and anywhere on it for the others.
export function hitTestClick(item: BoardItem, x: number, y: number, tolerance: number): boolean {
  const type = typeOf(item)
  if (!type?.hitTestOutline) return hitTestItem(item, x, y, tolerance)
  const [localX, localY] = toItemFrame(item, x, y)
  return type.hitTestOutline(item, localX, localY, tolerance)
}

// Whether a marquee selects an item: by touching its outline, for kinds that are only
// selected there, and by touching what marks it as selected for the others.
export function isInMarquee(item: BoardItem, box: Box): boolean {
  const marked = itemOutline(item)
  if (!marked || !boxesMeet(marked, box)) return false
  const path = typeOf(item)?.outlinePath?.(item)
  if (!path) return true
  const reach = inflate(box, path.strokeWidth / 2)
  const { points } = path
  let last = worldPoint(item, points[points.length - 2], points[points.length - 1])
  for (let i = 0; i < points.length; i += 2) {
    const next = worldPoint(item, points[i], points[i + 1])
    if (segmentMeetsBox(last.x, last.y, next.x, next.y, reach)) return true
    last = next
  }
  return false
}

// Whether a world point is within `reach` of the item's box, however the item is turned.
export function isNearBox(item: BoardItem, x: number, y: number, reach: number): boolean {
  const [localX, localY] = toItemFrame(item, x, y)
  return localX >= item.x - reach && localX <= item.x + item.w + reach && localY >= item.y - reach && localY <= item.y + item.h + reach
}

// Whether arrows can attach to this item.
export function isLinkable(item: BoardItem): boolean {
  return !!typeOf(item)?.anchors
}

function worldPoint(item: BoardItem, x: number, y: number): { x: number, y: number } {
  const turn = ownRotation(item)
  if (!turn) return { x, y }
  const [worldX, worldY] = applyMatrix(turn, x, y)
  return { x: worldX, y: worldY }
}

// Where an anchor is in the world, or null if arrows can't attach to this item.
export function anchorPoint(item: BoardItem, side: AnchorSide): { x: number, y: number } | null {
  const anchors = typeOf(item)?.anchors
  if (!anchors) return null
  const [u, v] = anchors[side]
  return worldPoint(item, item.x + u * item.w, item.y + v * item.h)
}

// The direction straight out of one side of the item, as a unit vector in the world.
export function anchorDirection(item: BoardItem, side: AnchorSide): { x: number, y: number } {
  const x = side === 'right' ? 1 : side === 'left' ? -1 : 0
  const y = side === 'bottom' ? 1 : side === 'top' ? -1 : 0
  if (!item.rotation) return { x, y }
  const angle = (item.rotation * Math.PI) / 180
  return { x: x * Math.cos(angle) - y * Math.sin(angle), y: x * Math.sin(angle) + y * Math.cos(angle) }
}

// A point `gap` world units straight out from the middle of one side of the item's box.
export function pointBesideBox(item: BoardItem, side: AnchorSide, gap: number): { x: number, y: number } {
  const midX = item.x + item.w / 2
  const midY = item.y + item.h / 2
  if (side === 'top') return worldPoint(item, midX, item.y - gap)
  if (side === 'bottom') return worldPoint(item, midX, item.y + item.h + gap)
  if (side === 'left') return worldPoint(item, item.x - gap, midY)
  return worldPoint(item, item.x + item.w + gap, midY)
}

// A copy of an item moved by (dx, dy).
export function moveItem(item: BoardItem, dx: number, dy: number): BoardItem {
  const moved = typeOf(item)?.moved
  return moved ? moved(item, dx, dy) : { ...item, x: tenth(item.x + dx), y: tenth(item.y + dy) }
}

// A copy of an item with a transform baked in.
export function transformItem(item: BoardItem, m: Matrix): BoardItem {
  const transformed = typeOf(item)?.transformed
  return transformed ? transformed(item, m) : boxTransformed(item, m)
}

// A copy of an item laid out again for its style, once that has changed.
export function restyleItem(item: BoardItem): BoardItem {
  return typeOf(item)?.restyled?.(item) ?? item
}
