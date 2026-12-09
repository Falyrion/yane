import { baselineOffset, boardFontFamily, measuringContext, onBoardFontChanged } from '@/features/editor-whiteboard/items/text'
import { wrapText } from '@/features/editor-whiteboard/items/stickyNote'
import { inflate, tenth } from '@/features/editor-whiteboard/model/geometry'
import { BOX_ANCHORS } from '@/features/editor-whiteboard/items/types'
import type { BoardItem, CanvasContext, DrawContext, ItemType } from '@/features/editor-whiteboard/items/types'
import type { PageType } from '@/features/pages'
import { i18n } from '@/shared/i18n'

// A link to another page. Like a page reference in a note, it stores which page and not
// what that page is called: its title and icon are looked up each time it's drawn, so a
// tile holds a copy of them, and has to be drawn again when the pages change. A page
// that's gone shows as deleted, on a surface in the board's own colour. It does store the
// page's type, which can't change, as a deleted page can't be asked what it was.
//
// It has one size and no settings. Its colours come from the theme (see boardTheme.ts).

export const PAGE_REFERENCE_WIDTH = 264
export const PAGE_REFERENCE_HEIGHT = 64
// The translation key of what a link to a deleted page says, by the page's type.
export const PAGE_REFERENCE_DELETED_TEXT: Record<PageType, string> = {
  note: 'editorWhiteboard.pageReference.noteDeleted',
  whiteboard: 'editorWhiteboard.pageReference.whiteboardDeleted',
}

const CORNER = 10
const FOLD = 16 // how much of the top right corner is folded over
const FOLD_CORNER = 4
const TILE_X = 12
const TILE_SIZE = 40
const TILE_CORNER = 8
const ICON_SIZE = 22
const TYPE_ICON_SIZE = 24
const TEXT_X = 64
const TEXT_ROOM = 156 // up to the arrow
const ARROW_X = 232
const ARROW_SIZE = 16
const ARROW_HOVER_SHIFT = 1
const TITLE_SIZE = 15
const TITLE_LINE_HEIGHT = 1.3
const TITLE_MAX_LINES = 2
const titleFont = () => `600 ${TITLE_SIZE}px ${boardFontFamily()}`
const iconFont = () => `${ICON_SIZE}px ${boardFontFamily()}`
const SHADOW_OFFSET = 4
const SHADOW_BLUR = 12


const SHADOW_ABOVE_PX = 40 // smaller than this on screen, nobody can tell, and blurring costs
const LEGIBLE_PX = 5 // below this on-screen font size, the title is drawn as a bar
const BARS_ABOVE_PX = 2 // and below this, there's only the reference
const BAR_HEIGHT = 12
const BAR_MAX_WIDTH = 150
const BAR_MIN_WIDTH = 40
const BAR_WIDTH_PER_CHAR = 7

// What a page without an emoji shows here. `x`, `y` and `size` are the path's view box.
export const PAGE_REFERENCE_ICONS: Record<PageType, { path: string, x: number, y: number, size: number }> = {
  note: {
    path: 'M320-240h320v-80H320v80Zm0-160h320v-80H320v80ZM240-80q-33 0-56.5-23.5T160-160v-640q0-33 23.5-56.5T240-880h320l240 240v480q0 33-23.5 56.5T720-80H240Zm280-520v-200H240v640h480v-440H520ZM240-800v200-200 640-640Z',
    x: 0,
    y: -960,
    size: 960,
  },
  whiteboard: {
    path: 'M12.48,16.83l8.38-8.38l-1.3-1.3l-8.38,8.38l1.3,1.3ZM5.95,19q-2.5-0.13-3.73-1.05T1,15.28q0-1.63 1.34-2.64t3.71-1.21q0.97-0.07 1.46-0.31Q8,10.88 8,10.45Q8,9.8 7.26,9.48T4.83,9L5,7Q7.58,7.2 8.79,8.04T10,10.45q0,1.32-0.96,2.07q-0.96,0.75-2.84,0.9q-1.6,0.13-2.4,0.59T3,15.28q0,0.87 0.7,1.26T6.05,17l-0.1,2Zm7,0.18L8.83,15.05L18.38,5.5Q18.88,5 19.56,5t1.19,0.5L22.5,7.25Q23,7.75 23,8.44T22.5,9.63l-9.55,9.55ZM8.98,20q-0.42,0.1-0.75-0.23T8,19.02l0.83-3.97l4.13,4.13L8.98,20Z',
    x: 0,
    y: 0,
    size: 24,
  },
}
const ESTIMATED_CHAR_WIDTH = 0.55 // where no canvas exists to measure with

export const isPageReference = (item: BoardItem) => item.type === 'pageReference'
export const pageReferenceTarget = (item: BoardItem) => String(item.pageId ?? '')

// Every page these items reference, which is what makes the board connected to them.
// Having a reference is enough, whether or not an arrow is attached to it. Damaged
// items are skipped.
export function collectPageLinks(items: BoardItem[]): Set<string> {
  const links = new Set<string>()
  for (const item of items) {
    if (!item || !isPageReference(item)) continue
    const target = pageReferenceTarget(item)
    if (target) links.add(target)
  }
  return links
}

const pageTypeOf = (item: BoardItem): PageType => (item.pageType === 'whiteboard' ? 'whiteboard' : 'note')

// `x` and `y` are its middle, where it was placed.
export function makePageReference(id: string, pageId: string, pageType: PageType, x: number, y: number): BoardItem {
  return { id, type: 'pageReference', x: tenth(x - PAGE_REFERENCE_WIDTH / 2), y: tenth(y - PAGE_REFERENCE_HEIGHT / 2), w: PAGE_REFERENCE_WIDTH, h: PAGE_REFERENCE_HEIGHT, pageId, pageType }
}

// The lines a title takes, and an ellipsis if that's more than there's room for.
export function titleLines(title: string, room: number, measure: (line: string) => number): string[] {
  const lines = wrapText(title, room, measure)
  if (lines.length <= TITLE_MAX_LINES) return lines
  let last = lines[TITLE_MAX_LINES - 1].trimEnd()
  while (last && measure(`${last}…`) > room) last = last.slice(0, -1).trimEnd()
  return [...lines.slice(0, TITLE_MAX_LINES - 1), `${last}…`]
}

// Only the title and the font decide where lines break, as every reference is the same
// width, and it's too slow to work out again each time a tile is drawn.
const linesByTitle = new Map<string, string[]>()

onBoardFontChanged(() => linesByTitle.clear())

function linesOf(title: string): string[] {
  let lines = linesByTitle.get(title)
  if (!lines) {
    const ctx = measuringContext()
    if (ctx) ctx.font = titleFont()
    lines = titleLines(title, TEXT_ROOM, (line) => (ctx ? ctx.measureText(line).width : line.length * TITLE_SIZE * ESTIMATED_CHAR_WIDTH))
    linesByTitle.set(title, lines)
  }
  return lines
}

// The outline sits half a unit inside the box, so all of its line is within it.
function traceBody(ctx: CanvasContext, { x, y, w, h }: BoardItem) {
  const left = x + 0.5
  const top = y + 0.5
  const right = x + w - 0.5
  const bottom = y + h - 0.5
  ctx.beginPath()
  ctx.moveTo(left + CORNER, top)
  ctx.lineTo(right - FOLD, top)
  ctx.lineTo(right, top + FOLD)
  ctx.lineTo(right, bottom - CORNER)
  ctx.arcTo(right, bottom, right - CORNER, bottom, CORNER)
  ctx.lineTo(left + CORNER, bottom)
  ctx.arcTo(left, bottom, left, bottom - CORNER, CORNER)
  ctx.lineTo(left, top + CORNER)
  ctx.arcTo(left, top, left + CORNER, top, CORNER)
  ctx.closePath()
}

function traceFold(ctx: CanvasContext, { x, y, w }: BoardItem) {
  const right = x + w - 0.5
  const top = y + 0.5
  ctx.beginPath()
  ctx.moveTo(right - FOLD, top)
  ctx.lineTo(right - FOLD, top + FOLD - FOLD_CORNER)
  ctx.arcTo(right - FOLD, top + FOLD, right - FOLD + FOLD_CORNER, top + FOLD, FOLD_CORNER)
  ctx.lineTo(right, top + FOLD)
  ctx.closePath()
}

function paintSheet(dc: DrawContext, item: BoardItem, surface: string, border: string, fold: string, dashed: boolean, shadow: boolean) {
  const { ctx, zoom } = dc
  traceBody(ctx, item)
  // A canvas's shadow is measured in pixels, whatever the transform.
  const shadowed = shadow && item.w * zoom >= SHADOW_ABOVE_PX
  if (shadowed) {
    ctx.shadowColor = dc.theme.pageReference.shadow
    ctx.shadowBlur = SHADOW_BLUR * zoom
    ctx.shadowOffsetY = SHADOW_OFFSET * zoom
  }
  dc.fill(surface)
  ctx.fill()
  if (shadowed) {
    ctx.shadowColor = 'transparent'
    ctx.shadowBlur = 0
    ctx.shadowOffsetY = 0
  }
  dc.stroke(border, 1, dashed ? 'dashed' : 'solid')
  ctx.stroke()

  traceFold(ctx, item)
  dc.fill(fold)
  ctx.fill()
  dc.stroke(border, 1, 'solid')
  ctx.stroke()
}

function paintTile(dc: DrawContext, item: BoardItem) {
  const { ctx } = dc
  const x = item.x + TILE_X
  const y = item.y + (item.h - TILE_SIZE) / 2
  const r = TILE_CORNER
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + TILE_SIZE, y, x + TILE_SIZE, y + TILE_SIZE, r)
  ctx.arcTo(x + TILE_SIZE, y + TILE_SIZE, x, y + TILE_SIZE, r)
  ctx.arcTo(x, y + TILE_SIZE, x, y, r)
  ctx.arcTo(x, y, x + TILE_SIZE, y, r)
  ctx.closePath()
  dc.fill(dc.theme.pageReference.preview)
  ctx.fill()
}

const iconPaths = new Map<PageType, Path2D>()

function iconPath(type: PageType): Path2D {
  let path = iconPaths.get(type)
  if (!path) {
    path = new Path2D(PAGE_REFERENCE_ICONS[type].path)
    iconPaths.set(type, path)
  }
  return path
}

function paintTypeIcon(dc: DrawContext, item: BoardItem, color: string) {
  const { ctx } = dc
  const type = pageTypeOf(item)
  const shape = PAGE_REFERENCE_ICONS[type]
  dc.fill(color)
  const scale = TYPE_ICON_SIZE / shape.size
  const inset = (TILE_SIZE - TYPE_ICON_SIZE) / 2
  ctx.save()
  ctx.translate(item.x + TILE_X + inset, item.y + (item.h - TILE_SIZE) / 2 + inset)
  ctx.scale(scale, scale)
  ctx.translate(-shape.x, -shape.y)
  ctx.fill(iconPath(type))
  ctx.restore()
}

function paintEmoji(dc: DrawContext, item: BoardItem, icon: string) {
  const { ctx } = dc
  dc.font(iconFont())
  dc.fill(dc.theme.pageReference.title) // what a symbol without colours of its own is drawn in
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(icon, item.x + TILE_X + TILE_SIZE / 2, item.y + item.h / 2)
  ctx.textAlign = 'start'
  ctx.textBaseline = 'alphabetic'
}

function paintText(dc: DrawContext, item: BoardItem, lines: string[], color: string) {
  const lineHeight = TITLE_SIZE * TITLE_LINE_HEIGHT
  const top = item.y + (item.h - lines.length * lineHeight) / 2
  const baseline = baselineOffset(TITLE_SIZE, TITLE_LINE_HEIGHT)
  dc.font(titleFont())
  dc.fill(color)
  for (let i = 0; i < lines.length; i++) {
    dc.ctx.fillText(lines[i], item.x + TEXT_X, top + baseline + i * lineHeight)
  }
}

function paintBar(dc: DrawContext, item: BoardItem, text: string, color: string) {
  const width = Math.min(BAR_MAX_WIDTH, BAR_MIN_WIDTH + text.length * BAR_WIDTH_PER_CHAR)
  dc.fill(color)
  dc.ctx.fillRect(item.x + TEXT_X, item.y + (item.h - BAR_HEIGHT) / 2, width, BAR_HEIGHT)
}

function paintArrow(dc: DrawContext, item: BoardItem, color: string, shift: number) {
  const { ctx } = dc
  const x = item.x + ARROW_X + shift
  const y = item.y + (item.h - ARROW_SIZE) / 2 - shift
  dc.stroke(color, 1.6)
  ctx.beginPath()
  ctx.moveTo(x + 4.5, y + 11.5)
  ctx.lineTo(x + 11.5, y + 4.5)
  ctx.moveTo(x + 5.5, y + 4.5)
  ctx.lineTo(x + 11.5, y + 4.5)
  ctx.lineTo(x + 11.5, y + 10.5)
  ctx.stroke()
}

function paintLive(dc: DrawContext, item: BoardItem, title: string, icon: string | undefined, hovered: boolean) {
  const colors = dc.theme.pageReference
  paintSheet(dc, item, hovered ? colors.backgroundHover : colors.background, hovered ? colors.borderHover : colors.border, colors.fold, false, true)

  const fontPx = TITLE_SIZE * dc.zoom
  if (fontPx < BARS_ABOVE_PX) return
  paintTile(dc, item)
  if (fontPx < LEGIBLE_PX) {
    paintBar(dc, item, title, colors.previewLine)
    return
  }
  if (icon) paintEmoji(dc, item, icon)
  else paintTypeIcon(dc, item, colors.icon)
  paintText(dc, item, linesOf(title), colors.title)
  paintArrow(dc, item, hovered ? colors.arrowHover : colors.arrow, hovered ? ARROW_HOVER_SHIFT : 0)
}

function paintDeleted(dc: DrawContext, item: BoardItem) {
  const deleted = dc.theme.pageReference.deleted
  paintSheet(dc, item, dc.background, deleted, dc.background, true, false)

  const fontPx = TITLE_SIZE * dc.zoom
  if (fontPx < BARS_ABOVE_PX) return
  const text = i18n.global.t(PAGE_REFERENCE_DELETED_TEXT[pageTypeOf(item)])
  if (fontPx < LEGIBLE_PX) {
    paintBar(dc, item, text, deleted)
    return
  }
  paintTypeIcon(dc, item, deleted)
  paintText(dc, item, linesOf(text), deleted)
}

// Paints a reference over how it looks on its tile, as the pointer being over it isn't
// something a tile can hold. A deleted page leads nowhere, so that has no such look.
export function paintPageReferenceHover(dc: DrawContext, item: BoardItem): void {
  const page = dc.pages?.get(pageReferenceTarget(item))
  if (page) paintLive(dc, item, page.title, page.icon, true)
}

const boxOf = (item: BoardItem) => ({ x0: item.x, y0: item.y, x1: item.x + item.w, y1: item.y + item.h })

export const pageReferenceType: ItemType = {
  styleGroup: 'pageReference',
  anchors: BOX_ANCHORS,
  gridSnap: 'move',
  keepsUpright: true,
  fixedSize: true,
  localBounds(item) {
    return inflate(boxOf(item), SHADOW_OFFSET + SHADOW_BLUR)
  },
  outline: boxOf,
  draw(dc, item) {
    const page = dc.pages?.get(pageReferenceTarget(item))
    if (page) paintLive(dc, item, page.title, page.icon, false)
    else paintDeleted(dc, item)
  },
  hitTest(item, x, y, tolerance) {
    return x >= item.x - tolerance && x <= item.x + item.w + tolerance && y >= item.y - tolerance && y <= item.y + item.h + tolerance
  },
}
