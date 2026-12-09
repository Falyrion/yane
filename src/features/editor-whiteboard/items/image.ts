import { tenth } from '@/features/editor-whiteboard/model/geometry'
import { cornerRadius, roundedBoxPath } from '@/features/editor-whiteboard/items/shapes'
import { BOX_ANCHORS } from '@/features/editor-whiteboard/items/types'
import type { BoardItem, CanvasContext, DrawContext, ItemType } from '@/features/editor-whiteboard/items/types'

// An image from the page's images/ folder, by filename in `src`. It shows a plain
// placeholder until its file has loaded, and a crossed-out box if the file is gone.
// A colour in `stroke` frames it with a border, and its corners are rounded like a
// rounded rectangle's unless `corners` is 'square'.

const BORDER_WIDTH = 4 // world units

export function makeImage(id: string, src: string, x: number, y: number, w: number, h: number): BoardItem {
  return { id, type: 'image', x: tenth(x), y: tenth(y), w: tenth(w), h: tenth(h), src }
}

const radiusOf = (item: BoardItem) => (item.corners === 'square' ? 0 : cornerRadius(item))

// The image's outline, as a new path.
function outline(ctx: CanvasContext, item: BoardItem, r: number) {
  ctx.beginPath()
  if (r > 0) roundedBoxPath(ctx, item.x, item.y, item.w, item.h, r)
  else ctx.rect(item.x, item.y, item.w, item.h)
}

// Runs `draw` clipped to the rounded outline. The DrawContext remembers the styles it
// set, and restoring the canvas would undo them behind its back, so `draw` mustn't set
// any: whatever it needs is set before the clip.
function clipped(dc: DrawContext, item: BoardItem, r: number, draw: () => void) {
  if (r <= 0) {
    draw()
    return
  }
  dc.ctx.save()
  outline(dc.ctx, item, r)
  dc.ctx.clip()
  draw()
  dc.ctx.restore()
}

function drawMissing(dc: DrawContext, item: BoardItem, r: number) {
  const { ctx } = dc
  dc.stroke(dc.theme.imageMissingMark, dc.pixel)
  clipped(dc, item, r, () => {
    ctx.beginPath()
    ctx.moveTo(item.x, item.y)
    ctx.lineTo(item.x + item.w, item.y + item.h)
    ctx.moveTo(item.x + item.w, item.y)
    ctx.lineTo(item.x, item.y + item.h)
    ctx.stroke()
  })
}

// The border lies inside the image's box, over its edges, so the image paints nothing
// outside its bounds. It's filled as a frame, between the outline and the same shape
// a border's width further in, rather than stroked, which needs no dash reset.
function drawBorder(dc: DrawContext, item: BoardItem, r: number) {
  if (typeof item.stroke !== 'string') return
  const width = Math.min(Math.max(BORDER_WIDTH, dc.pixel), item.w / 2, item.h / 2)
  if (!(width > 0)) return
  const { ctx } = dc
  const inner = { x: item.x + width, y: item.y + width, w: item.w - width * 2, h: item.h - width * 2 }
  const innerR = Math.max(r - width, 0)
  dc.fill(item.stroke)
  outline(ctx, item, r)
  if (innerR > 0) roundedBoxPath(ctx, inner.x, inner.y, inner.w, inner.h, innerR)
  else ctx.rect(inner.x, inner.y, inner.w, inner.h)
  ctx.fill('evenodd')
}

export const imageType: ItemType = {
  styleGroup: 'image',
  anchors: BOX_ANCHORS,
  gridSnap: 'moveAndResize',
  localBounds(item) {
    return { x0: item.x, y0: item.y, x1: item.x + item.w, y1: item.y + item.h }
  },
  draw(dc, item) {
    const image = typeof item.src === 'string' ? dc.images?.get(item.src, item.w * dc.zoom) : null
    const r = radiusOf(item)
    if (image && image !== 'missing') {
      clipped(dc, item, r, () => dc.ctx.drawImage(image, item.x, item.y, item.w, item.h))
    } else {
      dc.fill(dc.theme.imagePlaceholder)
      outline(dc.ctx, item, r)
      dc.ctx.fill()
      if (image === 'missing') drawMissing(dc, item, r)
    }
    drawBorder(dc, item, r)
  },
  hitTest(item, x, y, tolerance) {
    return x >= item.x - tolerance && x <= item.x + item.w + tolerance && y >= item.y - tolerance && y <= item.y + item.h + tolerance
  },
  mediaRefs(item: BoardItem) {
    return typeof item.src === 'string' ? [item.src] : []
  },
}
