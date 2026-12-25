import { connectorEnds, isConnector, linkOf, makeConnector, withEnd, withLink, withLinksRenamed, withoutLinks } from '@/features/editor-whiteboard/items/connector'
import { makeImage } from '@/features/editor-whiteboard/items/image'
import { isPageReference, makePageReference, paintPageReferenceHover } from '@/features/editor-whiteboard/items/pageReference'
import { smoothPath, makePen } from '@/features/editor-whiteboard/items/pen'
import { anchorPoint, canResize, canRotate, drawItems, hitTestClick, hitTestItem, isClickThrough, isInMarquee, isLinkable, isNearBox, itemBounds, itemOutline, moveItem, opacityOf, pointBesideBox, reflowsOnResize, resizeLimitsOf, restyleItem, snapsWhenMoved, snapsWhenResized, styleGroupOf, transformItem } from '@/features/editor-whiteboard/items/registry'
import { holdsShapeText, isFilledShape, makeBoxShape, paintShapePlaceholder, shapeFontSize, shapeText, withShapeText } from '@/features/editor-whiteboard/items/shapes'
import { makeStickyNote, stickyNoteColor, stickyNoteColorFor, stickyNoteFontSize, stickyNoteMinHeight, stickyNoteTilt, tiltFor, withStickyNoteText } from '@/features/editor-whiteboard/items/stickyNote'
import { defaultStyles, RANDOM_COLOR, sharedSettings, styleForGroup, toolSettings } from '@/features/editor-whiteboard/items/styles'
import { makeText, textFontSize, withText } from '@/features/editor-whiteboard/items/text'
import { boxesMeet, rotatedBox, tenth } from '@/features/editor-whiteboard/model/geometry'
import { snappedDrawSpan, snappedMove } from '@/features/editor-whiteboard/model/grid'
import { bringForward, bringToFront, sendBackward, sendToBack } from '@/features/editor-whiteboard/model/reorder'
import { arrowsLinkedTo, followLinks, withArrowsFollowing } from '@/features/editor-whiteboard/tools/links'
import type { ArrowLink, ConnectorEnd } from '@/features/editor-whiteboard/items/connector'
import type { GroupStyles, StyleOption, StyleSetting } from '@/features/editor-whiteboard/items/styles'
import type { StrokeKind, StrokeStyle } from '@/features/editor-whiteboard/items/pen'
import type { AnchorSide, BoardItem, DrawContext, ItemStyle, ResizeLimits, StyleGroup } from '@/features/editor-whiteboard/items/types'
import type { Board, BoardOp } from '@/features/editor-whiteboard/model/board'
import type { Box, Matrix } from '@/features/editor-whiteboard/model/geometry'
import type { PageType } from '@/features/pages'

// Everything about editing one open board that isn't the DOM: the active tool, the
// selection, the clipboard and what's on the overlay. BoardCanvas turns DOM events
// into calls here, and every change to the board itself is one op on Board.

export type BoxTool = 'roundedRect' | 'rect' | 'ellipse' | 'triangle' | 'diamond' | 'hexagon' | 'star'
export type ConnectorTool = 'arrow' | 'doubleArrow' | 'line'
export type ToolName = 'select' | StrokeKind | 'eraser' | 'text' | 'stickyNote' | BoxTool | ConnectorTool

const STROKE_TOOLS = new Set<string>(['pen', 'highlighter'])
const BOX_TOOLS = new Set<string>(['roundedRect', 'rect', 'ellipse', 'triangle', 'diamond', 'hexagon', 'star'])
const CONNECTOR_TOOLS = new Set<string>(['arrow', 'doubleArrow', 'line'])

const HIT_TOLERANCE_PX = 6
const DRAG_START_PX = 3 // how far a press moves before it's a drag and not a click
const PEN_MIN_STEP_PX = 0.5 // closer pen samples than this add nothing
const ERASER_STEP_PX = 4 // the gap between hit tests along the path of a fast eraser
const MIN_SHAPE_PX = 2 // smaller than this is a stray click, not a shape
const DUPLICATE_OFFSET_PX = 20
const MAX_OUTLINES = 200 // beyond this, a group shows only its outer box

const ANCHOR_SIDES: AnchorSide[] = ['top', 'right', 'bottom', 'left']

// The box around some items, turned ones included, or null for none.
function boundsOf(items: BoardItem[]): Box | null {
  let out: Box | null = null
  for (const item of items) {
    const local = { x0: item.x, y0: item.y, x1: item.x + item.w, y1: item.y + item.h }
    const box = item.rotation ? rotatedBox(local, item.rotation) : local
    if (!out) out = { ...box }
    else {
      out.x0 = Math.min(out.x0, box.x0)
      out.y0 = Math.min(out.y0, box.y0)
      out.x1 = Math.max(out.x1, box.x1)
      out.y1 = Math.max(out.y1, box.y1)
    }
  }
  return out
}
const ANCHOR_SNAP_PX = 14 // how close the pointer has to be for an arrow to attach
const MIN_LINKABLE_PX = 12 // smaller than this on screen, an item takes no arrows
const ANCHOR_DOT_PX = 4.5
const ANCHOR_DOT_STROKE_PX = 1.5
// With the Select tool, a press on a dot starts an arrow. These dots sit outside the
// box, between the resize handles on its edge and the rotate handle above it.
const OUTER_DOT_GAP_PX = 14
const OUTER_DOT_HIT_PX = 8

// A pointer event, in both coordinate systems.
export interface PointerInput {
  x: number // world
  y: number
  screenX: number
  screenY: number
  shift: boolean
  alt?: boolean // held to drag without snapping to the grid
}

// What the session needs from whatever is showing the board.
export interface SessionHost {
  zoom(): number
  // These world areas look different now.
  invalidate(changed: Box[]): void
  // The overlay's content changed.
  requestOverlay(): void
  // The same, for when it can't wait for the next frame.
  drawOverlayNow(): void
  // Resolves once the board underneath shows the latest edits.
  whenDrawn(): Promise<void>
  // The tool, selection or text editor changed, so the UI around the board has to follow.
  uiChanged(): void
  // Only where the selection handles go changed, as during a drag.
  handlesChanged(): void
  // The Select tool was clicked on empty space, without dragging. Screen coordinates.
  emptyClicked?(screenX: number, screenY: number): void
}

// What the selection handles should show.
export type HandleTarget =
  | { kind: 'box', x: number, y: number, w: number, h: number, rotation: number, keepRatio: boolean, rotatable: boolean, resizable: boolean }
  | { kind: 'ends', x0: number, y0: number, x1: number, y1: number }

// A value for each of the fields that style an item.
type StyleValues = { [field in keyof ItemStyle]?: StyleOption }

// What the settings panel shows. Without settings, it's hidden.
export interface StyleSettings {
  settings: readonly StyleSetting[]
  values: StyleValues
}

// A text box being typed in, which is a label's text or a sticky note's.
export interface TextEdit {
  item: BoardItem | null // the item being edited, or null for a new one
  x: number
  y: number
  fontSize: number
  color: string // a sticky note's own colour, since its text always has the same one
  rotation: number
  text: string
  stickyNote: { w: number, minH: number, tilt: number } | null // what else there is to a sticky note
  // The shape this is the text of, as styled so far, or null for a label or sticky note.
  // Its own text is left as it was: `text` is what's being written.
  shape: BoardItem | null
}

// The settings only text in a shape has, which a shape without text doesn't show.
const SHAPE_TEXT_FIELDS = new Set<string>(['fontSize', 'textColor'])

// Items drawn on the overlay instead of on the board, moved by a transform. Arrows
// following them are worked out one by one, so they don't take the transform.
interface Preview {
  items: BoardItem[]
  matrix: Matrix | null
  arrows?: BoardItem[]
  reflowed?: BoardItem[] // already resized, since the matrix would stretch them
}

// An anchor found near a point, and where it is.
export interface AnchorHit {
  item: BoardItem
  side: AnchorSide
  x: number
  y: number
}

// The dots showing on one item. `outer` means the Select tool's dots outside its box,
// and otherwise they're on the anchors themselves.
interface AnchorDots {
  id: string
  active: AnchorSide | null
  outer: boolean
}

interface Tool {
  down(input: PointerInput): void
  move(input: PointerInput): void
  up(input: PointerInput): void
  // Throws away whatever this press was doing.
  cancel(): void
  // The pointer moved with nothing pressed.
  hover?(input: PointerInput): void
  // Paints what's only on the overlay.
  paint?(dc: DrawContext): void
}

const IDLE: Tool = { down() {}, move() {}, up() {}, cancel() {} }

export class BoardSession {
  readonly selection = new Set<string>()
  readonly hidden = new Set<string>()
  styles: GroupStyles = defaultStyles()
  addTextLabel = '' // the hint in a selected shape without text, in the app's language
  toolName: ToolName = 'select'
  textEdit: TextEdit | null = null

  // With a random sticky note colour picked, the one the next note gets. It's picked
  // ahead, so the toolbar can show it.
  private nextStickyNoteFill = stickyNoteColorFor(Math.random())

  private tool: Tool = IDLE
  private pressed = false
  private handleDragging = false
  private endDragPreview: BoardItem | null = null // an arrow as it is while one end is dragged
  private preview: Preview | null = null
  private previewToken = 0
  private clipboard: BoardItem[] = []
  private dragOffset = { x: 0, y: 0 }
  // What a move puts on the grid: the box around what's dragged that snaps, if any of it does.
  private moveSnapBox: Box | null = null
  private dragItems: BoardItem[] = []
  private dragArrows: BoardItem[] = []
  private stylePreviewing = false // the selection is on the overlay with a style being tried
  private anchorDots: AnchorDots | null = null
  private hoveredReferenceId: string | null = null
  private cachedBounds: Box | null | undefined
  private cachedRotatable: boolean | undefined
  private cachedResizable: boolean | undefined
  private readonly stopWatching: () => void

  constructor(readonly board: Board, private readonly host: SessionHost) {
    this.tool = this.makeTool('select')
    this.stopWatching = board.subscribe(() => this.boardChanged())
  }

  destroy(): void {
    this.stopWatching()
  }

  // True while a press is doing something that a keyboard edit would pull the rug
  // out from under.
  get busy(): boolean {
    return this.pressed || this.handleDragging || this.textEdit !== null
  }

  private boardChanged() {
    this.cachedBounds = undefined
    this.cachedRotatable = undefined
    this.cachedResizable = undefined
    for (const id of this.selection) {
      if (!this.board.get(id)) this.selection.delete(id)
    }
    this.host.uiChanged()
  }

  // ---------------------------------------------------------------------
  // Tools
  // ---------------------------------------------------------------------

  setTool(name: ToolName): void {
    if (this.pressed) this.cancelPress()
    if (this.textEdit) this.commitTextEdit(this.textEdit.text)
    this.showAnchors(null)
    this.setHoveredReference(null)
    this.toolName = name
    this.tool = this.makeTool(name)
    if (name !== 'select') this.setSelection([])
    this.host.uiChanged()
    this.host.requestOverlay()
  }

  pointerDown(input: PointerInput): void {
    this.pressed = true
    this.tool.down(input)
  }

  pointerMove(input: PointerInput): void {
    if (this.pressed) this.tool.move(input)
    else if (!this.handleDragging && !this.textEdit) this.tool.hover?.(input)
  }

  // The pointer left the board.
  pointerLeft(): void {
    if (!this.pressed && !this.handleDragging) this.showAnchors(null)
    this.setHoveredReference(null)
  }

  pointerUp(input: PointerInput): void {
    if (!this.pressed) return
    this.pressed = false
    this.tool.up(input)
  }

  // For the tools: tells the host about a click on empty space.
  clickedEmptySpace(screenX: number, screenY: number): void {
    this.host.emptyClicked?.(screenX, screenY)
  }

  cancelPress(): void {
    if (!this.pressed) return
    this.pressed = false
    this.tool.cancel()
    this.host.requestOverlay()
  }

  private makeTool(name: ToolName): Tool {
    if (name === 'select') return new SelectTool(this)
    if (STROKE_TOOLS.has(name)) return new PenTool(this, name as StrokeKind)
    if (name === 'eraser') return new EraserTool(this)
    if (name === 'text') return new TextTool(this)
    if (name === 'stickyNote') return new StickyNoteTool(this)
    if (BOX_TOOLS.has(name)) return new DragShapeTool(this, name)
    if (CONNECTOR_TOOLS.has(name)) return new DrawConnectorTool(this, name)
    return IDLE
  }

  get tolerance(): number {
    return HIT_TOLERANCE_PX / this.host.zoom()
  }

  get zoom(): number {
    return this.host.zoom()
  }

  // The top visible item at a point, of those `skip` doesn't rule out. A point inside a
  // shape isn't on the shape. It's on what's under it, unless a fill covers that.
  topItemAt(x: number, y: number, skip?: (item: BoardItem) => boolean): BoardItem | null {
    const { tolerance } = this
    const isOn = (item: BoardItem) => hitTestClick(item, x, y, tolerance)
    const top = this.board.hitTest(x, y, tolerance, (item) => this.hidden.has(item.id) || !!skip?.(item) || (!isFilledShape(item) && !isOn(item)))
    return top && isOn(top) ? top : null
  }

  // The item a click at a point is meant for. A highlight is on top of what it marks, but
  // that's still what gets clicked, unless the highlight is what's selected.
  itemAt(x: number, y: number): BoardItem | null {
    return this.topItemAt(x, y, (item) => isClickThrough(item) && !this.selection.has(item.id)) ?? this.topItemAt(x, y)
  }

  // The item that text written at a point is meant for: what a click there would select,
  // or else the shape around the point.
  textTargetAt(x: number, y: number): BoardItem | null {
    const item = this.itemAt(x, y)
    if (item && !isClickThrough(item)) return item
    return this.board.hitTest(x, y, this.tolerance, (other) => this.hidden.has(other.id) || !holdsShapeText(other.type))
  }

  // Whether a point is inside the one shape that's selected, or in the box around a group.
  isInsideSelection(x: number, y: number): boolean {
    if (this.selection.size === 1) {
      const [item] = this.selectedItems()
      return !!item && holdsShapeText(item.type) && hitTestItem(item, x, y, this.tolerance)
    }
    const box = this.selectionBounds()
    return !!box && x >= box.x0 && x <= box.x1 && y >= box.y0 && y <= box.y1
  }

  // Every edit from a tool or command, along with what it means for linked arrows.
  apply(op: BoardOp): void {
    this.board.apply(withArrowsFollowing(this.board, op))
  }

  // Adds items on top of everything.
  addOnTop(items: BoardItem[]): void {
    const start = this.board.scene.items.length
    this.apply({ kind: 'add', entries: items.map((item, i) => ({ index: start + i, item })) })
  }

  // Adds items on top and selects them, unless a press has begun in the meantime, which
  // keeps what it's doing.
  private addSelected(items: BoardItem[]) {
    this.addOnTop(items)
    if (this.busy) return
    if (this.toolName !== 'select') this.setTool('select')
    this.setSelection(items.map((item) => item.id))
  }

  // Adds images already saved to the page, on top and selected.
  addImages(images: { src: string, x: number, y: number, w: number, h: number }[]): void {
    if (images.length === 0) return
    this.addSelected(images.map(({ src, x, y, w, h }) => makeImage(crypto.randomUUID(), src, x, y, w, h)))
  }

  // Adds a link to a page, centred on a point, on top and selected.
  addPageReference(pageId: string, pageType: PageType, x: number, y: number): void {
    this.addSelected([makePageReference(crypto.randomUUID(), pageId, pageType, x, y)])
  }

  // ---------------------------------------------------------------------
  // What's on the overlay
  // ---------------------------------------------------------------------

  // Takes items off the board, so the overlay can show them somewhere else.
  setHidden(ids: Iterable<string>): void {
    const changed: Box[] = []
    const next = new Set(ids)
    for (const id of this.hidden) {
      if (next.has(id)) continue
      const item = this.board.get(id)
      if (item) changed.push(itemBounds(item)!)
    }
    for (const id of next) {
      if (this.hidden.has(id)) continue
      changed.push(itemBounds(this.board.get(id)!)!)
    }
    this.hidden.clear()
    for (const id of next) this.hidden.add(id)
    if (changed.length > 0) this.host.invalidate(changed)
  }

  // The tool's own part of the overlay changed.
  redraw(): void {
    this.host.requestOverlay()
  }

  setPreview(preview: Preview | null): void {
    this.previewToken++
    this.preview = preview
    this.host.requestOverlay()
  }

  // Keeps showing items until the board underneath has caught up, so finishing a
  // drag or a stroke doesn't blink. They go in the frame the board shows them, since
  // anything see-through would otherwise look darker for a frame, being there twice.
  holdPreviewUntilDrawn(items: BoardItem[]): void {
    this.setPreview({ items, matrix: null })
    const token = this.previewToken
    void this.host.whenDrawn().then(() => {
      if (token !== this.previewToken) return
      this.setPreview(null)
      this.host.drawOverlayNow()
    })
  }

  // Paints the overlay. The context maps world to pixels already.
  paintOverlay(dc: DrawContext): void {
    if (this.preview) {
      const { ctx } = dc
      const { matrix, arrows, reflowed } = this.preview
      if (arrows) drawItems(dc, arrows)
      const base = ctx.getTransform()
      if (matrix) ctx.transform(matrix.a, matrix.b, matrix.c, matrix.d, matrix.e, matrix.f)
      drawItems(dc, this.preview.items)
      ctx.setTransform(base)
      if (reflowed) drawItems(dc, reflowed)
    }

    if (this.selection.size > 1 && this.selection.size <= MAX_OUTLINES && !this.preview) {
      dc.stroke(dc.theme.selection, dc.pixel)
      for (const id of this.selection) {
        const box = itemOutline(this.board.get(id)!)
        if (box) dc.ctx.strokeRect(box.x0, box.y0, box.x1 - box.x0, box.y1 - box.y0)
      }
    }

    const hovered = this.hoveredPageReference
    if (hovered && !this.preview && !this.hidden.has(hovered.id)) paintPageReferenceHover(dc, hovered)

    // A shape on its own in the selection shows where its text would go.
    if (this.selection.size === 1 && !this.preview && !this.textEdit) {
      const [id] = this.selection
      const item = this.board.get(id)
      if (item && !this.hidden.has(id)) paintShapePlaceholder(dc, item, this.addTextLabel)
    }

    this.tool.paint?.(dc)
    this.paintAnchorDots(dc)
  }

  private paintAnchorDots(dc: DrawContext) {
    const dots = this.anchorDots
    const item = dots && this.board.get(dots.id)
    if (!dots || !item) return
    const { ctx } = dc
    const unit = 1 / this.zoom
    dc.stroke(dc.theme.selection, ANCHOR_DOT_STROKE_PX * unit)
    for (const side of ANCHOR_SIDES) {
      const point = dots.outer ? pointBesideBox(item, side, OUTER_DOT_GAP_PX * unit) : anchorPoint(item, side)!
      dc.fill(side === dots.active ? dc.theme.selection : dc.theme.handleFill)
      ctx.beginPath()
      ctx.arc(point.x, point.y, ANCHOR_DOT_PX * unit, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
    }
  }

  // ---------------------------------------------------------------------
  // Anchors
  // ---------------------------------------------------------------------

  // Whether the pointer is on a dot that would start an arrow.
  get onOuterDot(): boolean {
    return !!this.anchorDots?.outer && this.anchorDots.active !== null
  }

  // Which item's dots show, if any.
  showAnchors(dots: AnchorDots | null): void {
    const before = this.anchorDots
    if (before?.id === dots?.id && before?.active === dots?.active && before?.outer === dots?.outer) return
    const wasOnDot = this.onOuterDot
    this.anchorDots = dots
    this.host.requestOverlay()
    if (this.onOuterDot !== wasOnDot) this.host.uiChanged()
  }

  private takesArrows(item: BoardItem, except?: string) {
    return isLinkable(item) && item.id !== except && !this.hidden.has(item.id) && Math.max(item.w, item.h) * this.zoom >= MIN_LINKABLE_PX
  }

  // The closest anchor in reach of a point. `except` is an item that doesn't count,
  // since an arrow can't connect an item to itself.
  findAnchor(x: number, y: number, except?: string): AnchorHit | null {
    const reach = ANCHOR_SNAP_PX / this.zoom
    let best: AnchorHit | null = null
    let bestDistance = reach
    for (const item of this.board.itemsIn({ x0: x - reach, y0: y - reach, x1: x + reach, y1: y + reach })) {
      if (!this.takesArrows(item, except)) continue
      for (const side of ANCHOR_SIDES) {
        const point = anchorPoint(item, side)!
        const distance = Math.hypot(point.x - x, point.y - y)
        if (distance <= bestDistance) {
          best = { item, side, ...point }
          bestDistance = distance
        }
      }
    }
    return best
  }

  private itemTakingArrowsAt(x: number, y: number, except?: string) {
    return this.board.hitTest(x, y, this.tolerance, (item) => !this.takesArrows(item, except))
  }

  // Shows the anchors around a point for attaching an arrow, and returns the one the
  // arrow would attach to.
  snapToAnchor(x: number, y: number, except?: string): AnchorHit | null {
    const hit = this.findAnchor(x, y, except)
    const item = hit?.item ?? this.itemTakingArrowsAt(x, y, except)
    this.showAnchors(item ? { id: item.id, active: hit?.side ?? null, outer: false } : null)
    return hit
  }

  private outerDotAt(item: BoardItem, x: number, y: number): AnchorSide | null {
    const unit = 1 / this.zoom
    for (const side of ANCHOR_SIDES) {
      const point = pointBesideBox(item, side, OUTER_DOT_GAP_PX * unit)
      if (Math.hypot(point.x - x, point.y - y) <= OUTER_DOT_HIT_PX * unit) return side
    }
    return null
  }

  // The Select tool's dots follow the pointer. Once showing, they stay while the pointer
  // is around the item's box, or it could never reach them.
  hoverOuterDots(x: number, y: number): void {
    if (this.selection.size > 1) {
      this.showAnchors(null)
      return
    }
    const current = this.anchorDots ? this.board.get(this.anchorDots.id) : undefined
    const side = current ? this.outerDotAt(current, x, y) : null
    if (current && side) {
      this.showAnchors({ id: current.id, active: side, outer: true })
      return
    }
    const hit = this.itemTakingArrowsAt(x, y)
    const reach = (OUTER_DOT_GAP_PX + OUTER_DOT_HIT_PX) / this.zoom
    const item = hit ?? (current && isNearBox(current, x, y, reach) ? current : null)
    this.showAnchors(item ? { id: item.id, active: null, outer: true } : null)
  }

  // The anchor behind the showing dot at a point.
  outerDotAnchor(x: number, y: number): AnchorHit | null {
    const item = this.anchorDots?.outer ? this.board.get(this.anchorDots.id) : undefined
    const side = item ? this.outerDotAt(item, x, y) : null
    return item && side ? { item, side, ...anchorPoint(item, side)! } : null
  }

  // ---------------------------------------------------------------------
  // Links to pages
  // ---------------------------------------------------------------------

  // The link to a page that's under the pointer, with the Select tool.
  get hoveredPageReference(): BoardItem | null {
    return (this.hoveredReferenceId && this.board.get(this.hoveredReferenceId)) || null
  }

  private setHoveredReference(id: string | null) {
    if (id === this.hoveredReferenceId) return
    this.hoveredReferenceId = id
    this.host.requestOverlay()
    this.host.uiChanged()
  }

  // The link to a page that a click at a point is meant for.
  pageReferenceAt(x: number, y: number): BoardItem | null {
    const item = this.itemAt(x, y)
    return item && isPageReference(item) ? item : null
  }

  hoverPageReference(x: number, y: number): void {
    this.setHoveredReference(this.pageReferenceAt(x, y)?.id ?? null)
  }

  // ---------------------------------------------------------------------
  // The selection
  // ---------------------------------------------------------------------

  selectedItems(): BoardItem[] {
    const out: BoardItem[] = []
    for (const id of this.selection) {
      const item = this.board.get(id)
      if (item) out.push(item)
    }
    return out
  }

  setSelection(ids: Iterable<string>): void {
    const next = [...ids]
    this.selection.clear()
    for (const id of next) this.selection.add(id)
    this.cachedBounds = undefined
    this.cachedRotatable = undefined
    this.cachedResizable = undefined
    this.host.uiChanged()
    this.host.requestOverlay()
  }

  // The selection is the same, but where it is on the board has changed.
  refreshSelection(): void {
    this.setSelection(this.selection)
  }

  selectAll(): void {
    if (this.toolName !== 'select') this.setTool('select')
    this.setSelection(this.board.liveIds())
  }

  // The box around the selection's items, turned ones included.
  selectionBounds(): Box | null {
    if (this.cachedBounds !== undefined) return this.cachedBounds
    this.cachedBounds = boundsOf(this.selectedItems())
    return this.cachedBounds
  }

  // Whether this board has moving and resizing snap to the grid.
  get snapsToGrid(): boolean {
    return this.board.scene.settings.snapToGrid === true
  }

  // Whether resizing the selection snaps its edges to the grid. A resize scales whatever
  // is selected, so a text label among it would get a font size that isn't a step.
  resizeSnapsToGrid(): boolean {
    if (!this.snapsToGrid) return false
    const items = this.selectedItems()
    return items.some(snapsWhenResized) && !items.some((item) => item.type === 'text')
  }

  // Whether the selection can be rotated: not with anything in it that has to stay upright.
  private selectionRotatable(): boolean {
    this.cachedRotatable ??= this.selectedItems().every(canRotate)
    return this.cachedRotatable
  }

  // Whether the selection can be resized: not with anything in it that has one size.
  private selectionResizable(): boolean {
    this.cachedResizable ??= this.selectedItems().every(canResize)
    return this.cachedResizable
  }

  // ---------------------------------------------------------------------
  // Dragging the selection, and the arrows that come along
  // ---------------------------------------------------------------------

  // Most of what's selected moves as one, under the preview's matrix. An arrow attached
  // to any of it can't, since its other end may be staying put, so it's worked out by
  // itself. An arrow that's selected without any of what it's attached to is the thing
  // being dragged, and lets go of them when the drag lands.
  private startSelectionDrag() {
    this.dragArrows = arrowsLinkedTo(this.board, this.selection)
    const arrowIds = new Set(this.dragArrows.map((arrow) => arrow.id))
    // Any arrow left here lets go when the drag lands, and so shows straight until then.
    this.dragItems = this.selectedItems()
      .filter((item) => !arrowIds.has(item.id))
      .map((item) => (isConnector(item) ? withoutLinks(item) : item))
    this.showAnchors(null)
    this.setHidden([...this.selection, ...arrowIds])
  }

  private previewSelectionDrag(matrix: Matrix | null, change: (item: BoardItem) => BoardItem, resizing = false) {
    const itemById = (id: string) => {
      const item = this.board.get(id)
      return item && this.selection.has(id) ? change(item) : item
    }
    const arrows = this.dragArrows.map((arrow) => followLinks(this.selection.has(arrow.id) ? change(arrow) : arrow, itemById))
    if (!resizing) {
      this.setPreview({ items: this.dragItems, matrix, arrows })
      return
    }
    const items = this.dragItems.filter((item) => !reflowsOnResize(item))
    const reflowed = this.dragItems.filter(reflowsOnResize).map(change)
    this.setPreview({ items, matrix, arrows, reflowed })
  }

  private finishSelectionDrag(change: (item: BoardItem) => BoardItem) {
    const following = new Set(this.dragArrows.map((arrow) => arrow.id))
    const items = this.selectedItems().map((item) => {
      const next = change(item)
      return isConnector(next) && !following.has(next.id) ? withoutLinks(next) : next
    })
    this.apply({ kind: 'replace', items })
    const shown = new Set([...this.selection, ...following])
    this.dropSelectionDrag()
    this.holdPreviewUntilDrawn([...shown].map((id) => this.board.get(id)!))
  }

  private dropSelectionDrag() {
    this.dragItems = []
    this.dragArrows = []
    this.setHidden([])
  }

  beginSelectionMove(): void {
    this.startSelectionDrag()
    this.moveSnapBox = boundsOf(this.selectedItems().filter(snapsWhenMoved))
  }

  // The move a drag by dx, dy makes: onto the grid, unless this board doesn't snap,
  // nothing dragged snaps, or the drag is with Alt held.
  snappedDrag(dx: number, dy: number, alt = false): { dx: number, dy: number } {
    const box = this.moveSnapBox
    if (!box || alt || !this.snapsToGrid) return { dx, dy }
    const snapped = snappedMove(box, dx, dy)
    return { dx: tenth(snapped.dx), dy: tenth(snapped.dy) }
  }

  moveSelectionPreview(dx: number, dy: number): void {
    this.dragOffset = { x: dx, y: dy }
    this.previewSelectionDrag({ a: 1, b: 0, c: 0, d: 1, e: dx, f: dy }, (item) => moveItem(item, dx, dy))
    this.host.handlesChanged()
  }

  finishSelectionMove(dx: number, dy: number): void {
    this.dragOffset = { x: 0, y: 0 }
    this.moveSnapBox = null
    if (dx !== 0 || dy !== 0) {
      this.finishSelectionDrag((item) => moveItem(item, dx, dy))
    } else {
      const items = this.selectedItems()
      this.dropSelectionDrag()
      this.holdPreviewUntilDrawn(items)
    }
  }

  cancelSelectionMove(): void {
    this.dragOffset = { x: 0, y: 0 }
    this.moveSnapBox = null
    this.dropSelectionDrag()
    this.setPreview(null)
  }

  // Where the handles go. Null when the current state shows none.
  handleTarget(): HandleTarget | null {
    if (this.toolName !== 'select' || this.textEdit || this.selection.size === 0) return null
    const { x: dx, y: dy } = this.dragOffset

    if (this.selection.size === 1) {
      const item = this.endDragPreview ?? this.selectedItems()[0]
      if (!item) return null
      if (isConnector(item)) {
        const [x0, y0, x1, y1] = connectorEnds(item)
        return { kind: 'ends', x0: x0 + dx, y0: y0 + dy, x1: x1 + dx, y1: y1 + dy }
      }
      return {
        kind: 'box',
        x: item.x + dx,
        y: item.y + dy,
        w: item.w,
        h: item.h,
        rotation: item.rotation ?? 0,
        keepRatio: item.type === 'text' || item.type === 'image',
        rotatable: canRotate(item),
        resizable: canResize(item),
      }
    }

    const bounds = this.selectionBounds()
    if (!bounds) return null
    return {
      kind: 'box',
      x: bounds.x0 + dx,
      y: bounds.y0 + dy,
      w: bounds.x1 - bounds.x0,
      h: bounds.y1 - bounds.y0,
      rotation: 0,
      keepRatio: false,
      rotatable: this.selectionRotatable(),
      resizable: this.selectionResizable(),
    }
  }

  // ---------------------------------------------------------------------
  // Handles
  // ---------------------------------------------------------------------

  beginTransform(): void {
    this.handleDragging = true
    this.startSelectionDrag()
    this.previewSelectionDrag(null, (item) => item)
  }

  previewTransform(matrix: Matrix): void {
    this.previewSelectionDrag(matrix, (item) => transformItem(item, matrix), true)
  }

  // How small the selection can be resized to at a given width, if it has limits.
  resizeLimits(w: number): ResizeLimits | null {
    if (this.selection.size !== 1) return null
    const [item] = this.selectedItems()
    return item ? resizeLimitsOf(item, w) : null
  }

  endTransform(matrix: Matrix): void {
    this.handleDragging = false
    this.finishSelectionDrag((item) => transformItem(item, matrix))
    this.host.uiChanged()
  }

  beginEndDrag(): void {
    this.handleDragging = true
    this.showAnchors(null)
    this.setHidden(this.selection)
  }

  // The arrow with one end at a point, attached to an anchor if there's one in reach.
  private placeEnd(arrow: BoardItem, end: ConnectorEnd, x: number, y: number) {
    const otherEnd = linkOf(arrow, end === 'start' ? 'end' : 'start')
    const hit = this.snapToAnchor(x, y, otherEnd?.id)
    const point = hit ?? { x, y }
    const link = hit && { id: hit.item.id, anchor: hit.side }
    const placed = this.routeEnd(withLink(withEnd(arrow, end, point.x, point.y), end, link), end)
    const [x0, y0, x1, y1] = connectorEnds(placed)
    return { placed, point: end === 'start' ? { x: x0, y: y0 } : { x: x1, y: y1 } }
  }

  // An arrow with one end just placed, on the sides it should use now. With both ends
  // attached that may not be the anchor the pointer is at, so that one lights up instead.
  routeEnd(arrow: BoardItem, end: ConnectorEnd): BoardItem {
    const out = followLinks(arrow, (id) => this.board.get(id))
    const link = linkOf(out, end)
    if (link) this.showAnchors({ id: link.id, active: link.anchor, outer: false })
    return out
  }

  // Returns where the end landed, which an anchor may have pulled it to.
  previewEnd(end: ConnectorEnd, x: number, y: number): { x: number, y: number } {
    const item = this.selectedItems()[0]
    if (!item) return { x, y }
    const { placed, point } = this.placeEnd(item, end, x, y)
    this.setPreview({ items: [placed], matrix: null })
    // The far end may have changed sides, and its handle has to go along.
    this.endDragPreview = placed
    this.host.handlesChanged()
    return { x: point.x, y: point.y }
  }

  finishEnd(end: ConnectorEnd, x: number, y: number): void {
    this.handleDragging = false
    this.endDragPreview = null
    const before = this.selectedItems()[0]
    if (!before) return
    const { placed } = this.placeEnd(before, end, x, y)
    this.showAnchors(null)
    this.apply({ kind: 'replace', items: [placed] })
    this.setHidden([])
    this.holdPreviewUntilDrawn([placed])
    this.host.uiChanged()
  }

  // Puts back what a handle was changing.
  cancelHandleDrag(): void {
    if (!this.handleDragging) return
    this.handleDragging = false
    this.endDragPreview = null
    this.showAnchors(null)
    this.dropSelectionDrag()
    this.setPreview(null)
    this.refreshSelection()
  }

  // ---------------------------------------------------------------------
  // Commands
  // ---------------------------------------------------------------------

  undo(): void {
    if (!this.busy) this.board.undo()
  }

  redo(): void {
    if (!this.busy) this.board.redo()
  }

  deleteSelection(): void {
    if (this.selection.size === 0) return
    this.apply({ kind: 'remove', ids: [...this.selection] })
    this.setSelection([])
  }

  clearBoard(): void {
    this.apply({ kind: 'remove', ids: this.board.liveIds() })
    this.setSelection([])
  }

  private inOrder(): BoardItem[] {
    return this.selectedItems().sort((a, b) => this.board.rankOf(a.id)! - this.board.rankOf(b.id)!)
  }

  // Copies of items under new ids, placed on top and selected.
  private placeCopies(items: BoardItem[], dx: number, dy: number) {
    const newIds = new Map(items.map((item) => [item.id, crypto.randomUUID()]))
    const copies = items.map((item) => ({ ...withLinksRenamed(moveItem(item, tenth(dx), tenth(dy)), newIds), id: newIds.get(item.id)! }))
    if (copies.length === 0) return
    this.addOnTop(copies)
    if (this.toolName !== 'select') this.setTool('select')
    this.setSelection(copies.map((item) => item.id))
  }

  duplicate(): void {
    const offset = DUPLICATE_OFFSET_PX / this.zoom
    this.placeCopies(this.inOrder(), offset, offset)
  }

  copy(): boolean {
    if (this.selection.size === 0) return false
    this.clipboard = this.inOrder()
    return true
  }

  cut(): boolean {
    if (!this.copy()) return false
    this.deleteSelection()
    return true
  }

  // Pastes centred on a world point.
  paste(x: number, y: number): boolean {
    if (this.clipboard.length === 0) return false
    const boxes = this.clipboard.map((item) => ({ x0: item.x, y0: item.y, x1: item.x + item.w, y1: item.y + item.h }))
    const centreX = (Math.min(...boxes.map((b) => b.x0)) + Math.max(...boxes.map((b) => b.x1))) / 2
    const centreY = (Math.min(...boxes.map((b) => b.y0)) + Math.max(...boxes.map((b) => b.y1))) / 2
    this.placeCopies(this.clipboard, x - centreX, y - centreY)
    return true
  }

  private applyIfAny(op: BoardOp | null) {
    if (op) this.apply(op)
  }

  bringToFront(): void {
    this.applyIfAny(bringToFront(this.board, this.selection))
  }

  sendToBack(): void {
    this.applyIfAny(sendToBack(this.board, this.selection))
  }

  bringForward(): void {
    this.applyIfAny(bringForward(this.board, this.selection))
  }

  sendBackward(): void {
    this.applyIfAny(sendBackward(this.board, this.selection))
  }

  // ---------------------------------------------------------------------
  // Style
  // ---------------------------------------------------------------------

  // The groups that style changes apply to right now: the text being typed, else the
  // selected items, else what the tool draws.
  private styledGroups(): Set<StyleGroup> {
    if (this.textEdit) return new Set([this.textEdit.stickyNote ? 'stickyNote' : this.textEdit.shape ? 'shape' : 'text'])
    const types = this.selection.size > 0 ? this.selectedItems().map((item) => item.type) : [this.toolName]
    const groups = new Set<StyleGroup>()
    for (const type of types) {
      const group = styleGroupOf(type)
      if (group) groups.add(group)
    }
    return groups
  }

  // What the settings panel shows: the settings shared by everything being styled, and
  // their values on the first selected item, or else on what's next to be drawn.
  // A shape's text settings only show for a shape with text, or one being written in.
  styleSettings(): StyleSettings {
    const groups = this.styledGroups()
    const withText = this.textEdit?.shape || this.selectedItems().some((item) => holdsShapeText(item.type) && shapeText(item) !== '')
    const shared = groups.has('shape') && !withText
      ? sharedSettings(groups).filter((setting) => !SHAPE_TEXT_FIELDS.has(setting.field))
      : sharedSettings(groups)
    const item = this.textEdit ? null : this.selectedItems()[0]
    const settings = this.textEdit || item ? shared : toolSettings(shared)
    const values: StyleValues = {}
    const [group] = groups
    const shape = this.textEdit?.shape
    for (const { field, unset } of settings) {
      if (shape) values[field] = field === 'fontSize' ? this.textEdit!.fontSize : (shape[field] ?? unset) as StyleOption
      else if (this.textEdit) values[field] = field === 'fontSize' ? this.textEdit.fontSize : this.textEdit.color
      else if (item) values[field] = (item[field] ?? unset) as StyleOption
      else values[field] = (this.styles[group] as StyleValues)[field]
    }
    return { settings, values }
  }

  // Sets what's next to be drawn in the groups being styled, and restyles the selection
  // or the text being typed. An item only takes the settings its group has.
  setStyle(patch: Partial<ItemStyle>): void {
    // A style that was being tried out lands now, as one edit.
    const previewing = this.stylePreviewing
    const following = previewing ? this.dragArrows.map((arrow) => arrow.id) : []
    this.stylePreviewing = false

    const forTool = !this.textEdit && this.selection.size === 0
    for (const group of this.styledGroups()) {
      const style = styleForGroup(group, patch)
      // Recolouring a sticky note that's there leaves the random colour for new ones on.
      if (group === 'stickyNote' && !forTool && this.styles.stickyNote.fill === RANDOM_COLOR) delete style.fill
      Object.assign(this.styles[group], style)
    }

    if (this.textEdit) {
      this.styleTextEdit(patch)
    } else {
      const items = this.restyledSelection(patch)
      if (items.length > 0) this.apply({ kind: 'replace', items })
    }
    if (previewing) {
      this.dropSelectionDrag()
      this.holdPreviewUntilDrawn([...this.selectedItems(), ...following.map((id) => this.board.get(id)!)])
    }
    this.host.uiChanged()
  }

  // Shows a style on the selection or the text being typed without making it an edit
  // yet, as while a slider is dragged. Setting the style makes it one.
  previewStyle(patch: Partial<ItemStyle>): void {
    if (this.textEdit) {
      this.styleTextEdit(patch)
      this.host.uiChanged()
      return
    }
    if (this.selection.size === 0) return
    if (!this.stylePreviewing) {
      this.stylePreviewing = true
      this.startSelectionDrag()
    }
    const changed = new Map(this.restyledSelection(patch).map((item) => [item.id, item]))
    const itemById = (id: string) => changed.get(id) ?? this.board.get(id)
    const items = this.selectedItems().map((item) => changed.get(item.id) ?? item)
    const arrows = this.dragArrows.map((arrow) => followLinks(changed.get(arrow.id) ?? arrow, itemById))
    this.setPreview({ items, matrix: null, arrows })
  }

  // The selected items that a style changes, restyled. An item only takes the settings
  // its group has.
  private restyledSelection(patch: Partial<ItemStyle>): BoardItem[] {
    const items: BoardItem[] = []
    for (const item of this.selectedItems()) {
      const group = styleGroupOf(item.type)
      const style = group ? styleForGroup(group, patch) : {}
      // A field that's missing and one that's null both mean the setting is off.
      if (Object.entries(style).some(([field, value]) => (item[field] ?? null) !== value)) items.push(restyleItem({ ...item, ...style }))
    }
    return items
  }

  private styleTextEdit(patch: Partial<ItemStyle>) {
    const edit = this.textEdit!
    if (edit.shape) {
      const style = styleForGroup('shape', patch)
      edit.shape = { ...edit.shape, ...style }
      if (style.fontSize !== undefined) edit.fontSize = style.fontSize
      this.previewEditedShape()
      return
    }
    const style = styleForGroup(edit.stickyNote ? 'stickyNote' : 'text', patch)
    const color = edit.stickyNote ? style.fill : style.stroke
    if (color) edit.color = color
    if (style.fontSize !== undefined) edit.fontSize = style.fontSize
  }

  // ---------------------------------------------------------------------
  // Text
  // ---------------------------------------------------------------------

  beginNewText(x: number, y: number): void {
    const { stroke, fontSize } = this.styles.text
    this.textEdit = { item: null, x, y, fontSize, color: stroke, rotation: 0, text: '', stickyNote: null, shape: null }
    this.host.uiChanged()
  }

  // The colour the next sticky note gets, which with a random colour picked is the one
  // picked ahead for it.
  stickyNoteToolColor(): string {
    const { fill } = this.styles.stickyNote
    return fill === RANDOM_COLOR ? this.nextStickyNoteFill : fill
  }

  // A sticky note centred on a point, with its tilt picked here. It's only added once
  // it's written, so placing and writing it undo as one, and Esc leaves nothing behind.
  beginNewStickyNote(x: number, y: number): void {
    const { fontSize } = this.styles.stickyNote
    const fill = this.stickyNoteToolColor()
    if (this.styles.stickyNote.fill === RANDOM_COLOR) this.nextStickyNoteFill = stickyNoteColorFor(Math.random(), fill)
    const placed = makeStickyNote('', '', x, y, fill, tiltFor(Math.random()), fontSize)
    this.textEdit = {
      item: null,
      x: placed.x,
      y: placed.y,
      fontSize,
      color: fill,
      rotation: 0,
      text: '',
      stickyNote: { w: placed.w, minH: stickyNoteMinHeight(placed), tilt: stickyNoteTilt(placed) },
      shape: null,
    }
    this.host.uiChanged()
  }

  // A shape stays on show while its text is written, on the overlay and without its text,
  // which the editor shows instead. It grows as the text does.
  beginTextEdit(item: BoardItem): void {
    this.showAnchors(null)
    this.setSelection([])
    this.setHidden([item.id])
    const sticky = item.type === 'stickyNote'
    const shape = holdsShapeText(item.type)
    this.textEdit = {
      item,
      x: item.x,
      y: item.y,
      fontSize: sticky ? stickyNoteFontSize(item) : shape ? shapeFontSize(item) : textFontSize(item),
      color: sticky ? stickyNoteColor(item) : shape ? '' : item.stroke as string,
      rotation: item.rotation ?? 0,
      text: String(item.text ?? ''),
      stickyNote: sticky ? { w: item.w, minH: stickyNoteMinHeight(item), tilt: stickyNoteTilt(item) } : null,
      shape: shape ? item : null,
    }
    if (shape) this.previewEditedShape()
    this.host.uiChanged()
  }

  // The shape being written in, as it would be with the text so far: at the height that
  // takes, and in the style it has been given meanwhile.
  editedShape(text = this.textEdit?.text ?? ''): BoardItem | null {
    const edit = this.textEdit
    if (!edit?.shape) return null
    return withShapeText(edit.shape, text.trim() === '' ? '' : text)
  }

  private previewEditedShape() {
    const shape = this.editedShape()
    if (!shape) return
    const bare: BoardItem = { ...shape }
    delete bare.text
    this.setPreview({ items: [bare], matrix: null })
  }

  // What's in the editor now, as it's typed.
  setEditText(text: string): void {
    if (!this.textEdit) return
    this.textEdit.text = text
    if (this.textEdit.shape) this.previewEditedShape()
  }

  // Starts writing in the one selected item, if it has text or can hold some.
  editSelection(): boolean {
    if (this.selection.size !== 1 || this.textEdit) return false
    const [item] = this.selectedItems()
    if (!item || !holdsText(item)) return false
    this.beginTextEdit(item)
    return true
  }

  // An emptied label goes away, and text that never had anything in it never existed.
  // A sticky note is something to look at without any text, so it stays.
  commitTextEdit(text: string): void {
    const edit = this.textEdit
    if (!edit) return
    if (edit.shape && edit.item) {
      this.commitShapeText(edit.item, this.editedShape(text)!)
      return
    }
    this.textEdit = null
    const sticky = edit.stickyNote
    const empty = !sticky && text.trim() === ''

    if (edit.item) {
      const color = sticky ? stickyNoteColor(edit.item) : edit.item.stroke
      const fontSize = sticky ? stickyNoteFontSize(edit.item) : textFontSize(edit.item)
      if (empty) {
        this.setHidden([])
        this.apply({ kind: 'remove', ids: [edit.item.id] })
      } else if (text !== edit.item.text || edit.color !== color || edit.fontSize !== fontSize) {
        const item = sticky
          ? withStickyNoteText({ ...edit.item, fill: edit.color, fontSize: edit.fontSize }, text)
          : withText({ ...edit.item, stroke: edit.color, fontSize: edit.fontSize }, text)
        this.apply({ kind: 'replace', items: [item] })
        this.setHidden([])
        this.holdPreviewUntilDrawn([item])
      } else {
        this.setHidden([])
        this.holdPreviewUntilDrawn([edit.item])
      }
    } else if (!empty) {
      const item = sticky
        ? withStickyNoteText({ ...makeStickyNote(crypto.randomUUID(), '', 0, 0, edit.color, sticky.tilt, edit.fontSize), x: edit.x, y: edit.y }, text)
        : makeText(crypto.randomUUID(), text, edit.x, edit.y, edit.fontSize, edit.color)
      this.addOnTop([item])
      this.holdPreviewUntilDrawn([item])
    }
    this.host.uiChanged()
  }

  // A shape keeps itself whatever happens to its text: emptied, it only loses the text.
  private commitShapeText(before: BoardItem, after: BoardItem) {
    this.textEdit = null
    this.setHidden([])
    if (JSON.stringify(after) === JSON.stringify(before)) {
      this.holdPreviewUntilDrawn([before])
    } else {
      this.apply({ kind: 'replace', items: [after] })
      this.holdPreviewUntilDrawn([after])
    }
    this.host.uiChanged()
  }

  cancelTextEdit(): void {
    if (!this.textEdit) return
    const item = this.textEdit.item
    this.textEdit = null
    this.setHidden([])
    if (item) this.holdPreviewUntilDrawn([item])
    this.host.uiChanged()
  }

  // Double-click: edits the text under the pointer, if any, or in the shape there.
  editTextAt(x: number, y: number): void {
    const item = this.textTargetAt(x, y)
    if (item && holdsText(item)) this.beginTextEdit(item)
  }
}

// Whether an item is text, or something to write text in.
const holdsText = (item: BoardItem) => item.type === 'text' || item.type === 'stickyNote' || holdsShapeText(item.type)

// -----------------------------------------------------------------------
// Pen: the stroke stays on the overlay until the pen lifts.
// -----------------------------------------------------------------------

class PenTool implements Tool {
  private points: number[] = []
  private drawing = false

  constructor(private readonly session: BoardSession, private readonly kind: StrokeKind) {}

  down({ x, y }: PointerInput) {
    this.points = [x, y]
    this.drawing = true
  }

  move({ x, y }: PointerInput) {
    const { points } = this
    const minStep = PEN_MIN_STEP_PX / this.session.zoom
    if (Math.hypot(x - points[points.length - 2], y - points[points.length - 1]) < minStep) return
    points.push(x, y)
    this.session.redraw()
  }

  up() {
    this.drawing = false
    if (this.points.length < 4) {
      this.points = []
      this.session.setPreview(null)
      return
    }
    const item = makePen(crypto.randomUUID(), this.points, this.session.styles[this.kind], this.kind)
    this.points = []
    this.session.addOnTop([item])
    this.session.holdPreviewUntilDrawn([item])
  }

  cancel() {
    this.drawing = false
    this.points = []
  }

  paint(dc: DrawContext) {
    if (!this.drawing || this.points.length < 4) return
    const { stroke, strokeWidth, lineStyle }: StrokeStyle = this.session.styles[this.kind]
    dc.stroke(stroke, strokeWidth, lineStyle)
    dc.ctx.globalAlpha = opacityOf(this.kind)
    dc.ctx.stroke(smoothPath(this.points))
    dc.ctx.globalAlpha = 1
  }
}

// -----------------------------------------------------------------------
// Shapes: press, drag out, release.
// -----------------------------------------------------------------------

class DragShapeTool implements Tool {
  private startX = 0
  private startY = 0
  private id = ''
  private current: BoardItem | null = null
  private dragged = { w: 0, h: 0 } // how far the pointer has gone from the press

  constructor(
    private readonly session: BoardSession,
    private readonly type: string,
  ) {}

  down({ x, y }: PointerInput) {
    this.startX = x
    this.startY = y
    this.id = crypto.randomUUID()
    this.current = null
    this.dragged = { w: 0, h: 0 }
  }

  // On a board that snaps, the shape's corners go to the grid, as they would when
  // resized, unless Alt is held.
  move({ x, y, alt }: PointerInput) {
    const { startX, startY, session } = this
    this.dragged = { w: Math.abs(x - startX), h: Math.abs(y - startY) }
    const snaps = session.snapsToGrid && !alt && snapsWhenResized({ type: this.type } as BoardItem)
    const [x0, x1] = snaps ? snappedDrawSpan(startX, x) : [startX, x]
    const [y0, y1] = snaps ? snappedDrawSpan(startY, y) : [startY, y]
    this.current = makeBoxShape(this.id, this.type, x0, y0, x1, y1, session.styles.shape)
    session.setPreview({ items: [this.current], matrix: null })
  }

  // A stray click is told by how far the pointer went, since a snapped shape is never
  // smaller than a grid cell.
  up() {
    const item = this.current
    this.current = null
    const minSize = MIN_SHAPE_PX / this.session.zoom
    if (!item || this.dragged.w < minSize || this.dragged.h < minSize) {
      this.session.setPreview(null)
      return
    }
    this.session.addOnTop([item])
    this.session.holdPreviewUntilDrawn([item])
  }

  cancel() {
    this.current = null
    this.session.setPreview(null)
  }
}

// -----------------------------------------------------------------------
// Connectors: each end attaches to an anchor if it's near one, and is free otherwise.
// -----------------------------------------------------------------------

// One connector being drawn, which either the connector tools or a press on one of the
// Select tool's dots can start.
class ConnectorDraft {
  private readonly id = crypto.randomUUID()
  private readonly x: number
  private readonly y: number
  private readonly startLink: ArrowLink | null
  private current: BoardItem | null = null

  constructor(
    private readonly session: BoardSession,
    private readonly type: string,
    start: { x: number, y: number },
    startHit: AnchorHit | null,
  ) {
    this.x = startHit?.x ?? start.x
    this.y = startHit?.y ?? start.y
    this.startLink = startHit && { id: startHit.item.id, anchor: startHit.side }
  }

  move(x: number, y: number) {
    const { session } = this
    const hit = session.snapToAnchor(x, y, this.startLink?.id)
    const arrow = makeConnector(this.id, this.type, this.x, this.y, hit?.x ?? x, hit?.y ?? y, session.styles.connector)
    const linked = withLink(withLink(arrow, 'start', this.startLink), 'end', hit && { id: hit.item.id, anchor: hit.side })
    this.current = session.routeEnd(linked, 'end')
    session.setPreview({ items: [this.current], matrix: null })
  }

  // Adds the connector, unless this was only a stray click.
  finish(): BoardItem | null {
    const { session } = this
    const item = this.current
    const minSize = MIN_SHAPE_PX / session.zoom
    session.showAnchors(null)
    if (!item || (item.w < minSize && item.h < minSize)) {
      session.setPreview(null)
      return null
    }
    session.addOnTop([item])
    session.holdPreviewUntilDrawn([item])
    return item
  }

  cancel() {
    this.session.showAnchors(null)
    this.session.setPreview(null)
  }
}

class DrawConnectorTool implements Tool {
  private draft: ConnectorDraft | null = null

  constructor(
    private readonly session: BoardSession,
    private readonly type: string,
  ) {}

  hover({ x, y }: PointerInput) {
    this.session.snapToAnchor(x, y)
  }

  down(input: PointerInput) {
    this.draft = new ConnectorDraft(this.session, this.type, input, this.session.snapToAnchor(input.x, input.y))
  }

  move({ x, y }: PointerInput) {
    this.draft?.move(x, y)
  }

  up() {
    this.draft?.finish()
    this.draft = null
  }

  cancel() {
    this.draft?.cancel()
    this.draft = null
  }
}

// -----------------------------------------------------------------------
// Eraser: items vanish as the pointer crosses them, and one release is one undo.
// -----------------------------------------------------------------------

class EraserTool implements Tool {
  private lastX = 0
  private lastY = 0
  private readonly erased = new Set<string>()

  constructor(private readonly session: BoardSession) {}

  private eraseAt(x: number, y: number) {
    const item = this.session.topItemAt(x, y)
    if (!item) return
    this.erased.add(item.id)
    this.session.setHidden(this.erased)
  }

  down({ x, y }: PointerInput) {
    this.erased.clear()
    this.lastX = x
    this.lastY = y
    this.eraseAt(x, y)
  }

  // The pointer can jump far between events, so the path between them is checked too.
  move({ x, y }: PointerInput) {
    const distance = Math.hypot(x - this.lastX, y - this.lastY)
    const steps = Math.max(1, Math.ceil(distance / (ERASER_STEP_PX / this.session.zoom)))
    for (let i = 1; i <= steps; i++) {
      this.eraseAt(this.lastX + ((x - this.lastX) * i) / steps, this.lastY + ((y - this.lastY) * i) / steps)
    }
    this.lastX = x
    this.lastY = y
  }

  up() {
    if (this.erased.size > 0) {
      const ids = [...this.erased]
      this.erased.clear()
      this.session.setHidden([])
      this.session.apply({ kind: 'remove', ids })
    }
  }

  cancel() {
    this.erased.clear()
    this.session.setHidden([])
  }
}

// -----------------------------------------------------------------------
// Text: a click on a label edits it, as a click in a shape edits the text in it, and a
// click anywhere else starts a new label.
// -----------------------------------------------------------------------

class TextTool implements Tool {
  constructor(private readonly session: BoardSession) {}

  down() {}

  move() {}

  up({ x, y }: PointerInput) {
    const { session } = this
    const item = session.textTargetAt(x, y)
    if (item && (item.type === 'text' || holdsShapeText(item.type))) session.beginTextEdit(item)
    else session.beginNewText(x, y)
  }

  cancel() {}
}

// -----------------------------------------------------------------------
// Sticky notes: a click places one to write on, and the Select tool takes over from there.
// -----------------------------------------------------------------------

class StickyNoteTool implements Tool {
  constructor(private readonly session: BoardSession) {}

  down() {}

  move() {}

  up({ x, y }: PointerInput) {
    this.session.setTool('select')
    this.session.beginNewStickyNote(x, y)
  }

  cancel() {}
}

// -----------------------------------------------------------------------
// Select: click, shift-click, marquee, moving what's selected, and starting an arrow
// from an item's dots.
// -----------------------------------------------------------------------

type SelectPress = 'none' | 'pressing' | 'dragging' | 'marquee' | 'connecting'

class SelectTool implements Tool {
  private state: SelectPress = 'none'
  private startX = 0
  private startY = 0
  private startScreenX = 0
  private startScreenY = 0
  private dx = 0
  private dy = 0
  private marquee: Box | null = null
  private additive = false
  // A click on one item of a group, with no drag, narrows the selection to it.
  private narrowTo: string | null = null
  private draft: ConnectorDraft | null = null

  constructor(private readonly session: BoardSession) {}

  hover({ x, y }: PointerInput) {
    this.session.hoverOuterDots(x, y)
    this.session.hoverPageReference(x, y)
  }

  down({ x, y, screenX, screenY, shift }: PointerInput) {
    const { session } = this
    this.startX = x
    this.startY = y
    this.startScreenX = screenX
    this.startScreenY = screenY
    this.narrowTo = null
    this.additive = shift

    const dot = shift ? null : session.outerDotAnchor(x, y)
    if (dot) {
      this.draft = new ConnectorDraft(session, 'arrow', dot, dot)
      this.state = 'connecting'
      return
    }
    session.showAnchors(null)

    const hit = session.itemAt(x, y)
    if (shift) {
      if (hit) {
        const next = new Set(session.selection)
        if (next.has(hit.id)) next.delete(hit.id)
        else next.add(hit.id)
        session.setSelection(next)
        this.state = 'pressing'
        return
      }
      this.state = 'marquee'
      this.marquee = null
      return
    }

    if (hit) {
      if (session.selection.has(hit.id)) this.narrowTo = hit.id
      else session.setSelection([hit.id])
      this.state = 'pressing'
    } else if (session.isInsideSelection(x, y)) {
      this.state = 'pressing' // what's selected can be dragged from anywhere inside it
    } else {
      session.setSelection([])
      this.state = 'marquee'
      this.marquee = null
    }
  }

  move({ x, y, screenX, screenY, alt }: PointerInput) {
    const { session } = this
    if (this.state === 'pressing') {
      if (Math.hypot(screenX - this.startScreenX, screenY - this.startScreenY) < DRAG_START_PX) return
      if (session.selection.size === 0) {
        this.state = 'none'
        return
      }
      this.state = 'dragging'
      session.beginSelectionMove()
    }
    if (this.state === 'dragging') {
      const { dx, dy } = session.snappedDrag(tenth(x - this.startX), tenth(y - this.startY), alt)
      this.dx = dx
      this.dy = dy
      session.moveSelectionPreview(dx, dy)
    } else if (this.state === 'connecting') {
      this.draft?.move(x, y)
    } else if (this.state === 'marquee') {
      this.marquee = {
        x0: Math.min(this.startX, x),
        y0: Math.min(this.startY, y),
        x1: Math.max(this.startX, x),
        y1: Math.max(this.startY, y),
      }
      session.redraw()
    }
  }

  up({ screenX, screenY }: PointerInput) {
    const { session, state } = this
    this.state = 'none'

    // A press on empty space that never became a drag is a click there.
    if (state === 'marquee' && Math.hypot(screenX - this.startScreenX, screenY - this.startScreenY) < DRAG_START_PX) {
      session.clickedEmptySpace(this.startScreenX, this.startScreenY)
    }

    if (state === 'dragging') {
      session.finishSelectionMove(this.dx, this.dy)
      session.refreshSelection()
    } else if (state === 'connecting') {
      const arrow = this.draft?.finish()
      this.draft = null
      if (arrow) session.setSelection([arrow.id])
    } else if (state === 'pressing') {
      if (this.narrowTo) session.setSelection([this.narrowTo])
    } else if (state === 'marquee') {
      const box = this.marquee
      this.marquee = null
      if (box) {
        const items = session.board.itemsIn(box).filter((item) => isInMarquee(item, box))
        const ids = items.map((item) => item.id)
        session.setSelection(this.additive ? [...session.selection, ...ids] : ids)
      }
      session.redraw()
    }
  }

  cancel() {
    const { session } = this
    if (this.state === 'dragging') {
      session.cancelSelectionMove()
      session.refreshSelection()
    }
    this.draft?.cancel()
    this.draft = null
    this.marquee = null
    this.state = 'none'
  }

  paint(dc: DrawContext) {
    const box = this.marquee
    if (!box) return
    const { ctx } = dc
    dc.fill(dc.theme.selectionBox)
    ctx.fillRect(box.x0, box.y0, box.x1 - box.x0, box.y1 - box.y0)
    dc.stroke(dc.theme.selection, dc.pixel)
    ctx.strokeRect(box.x0, box.y0, box.x1 - box.x0, box.y1 - box.y0)
  }
}

