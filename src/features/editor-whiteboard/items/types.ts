import { DEFAULT_BOARD_THEME } from '@/features/editor-whiteboard/renderer/boardTheme'
import type { BoardTheme } from '@/features/editor-whiteboard/renderer/boardTheme'
import type { Box, Matrix } from '@/features/editor-whiteboard/model/geometry'

// One thing on a board, in its saved form. Every kind has a top-left box and may be
// rotated about the box's centre. Items are never changed in place: an edit makes a
// new object, so anything derived from an item can be cached against its identity.
// Fields this build doesn't know about stay on the object and get saved with it.
export interface BoardItem {
  id: string
  type: string
  x: number
  y: number
  w: number
  h: number
  rotation?: number
  [field: string]: unknown
}

// Hands out decoded images while drawing, which can't wait for a file to load. What it
// doesn't have yet, it starts loading, and the board redraws once that's done.
export interface ImageProvider {
  // The image to draw at `pixelWidth` device pixels wide, 'missing' if the file can't
  // be loaded, or null if it isn't ready.
  get(src: string, pixelWidth: number): CanvasImageSource | 'missing' | null
}

// Looks up what a link to a page shows, which isn't kept on the item.
export interface PageLookup {
  // The page's title and icon, or null if there's no such page (any more).
  get(pageId: string): { title: string, icon?: string } | null
}

// What drawing can ask about beyond the item. Without it, as in a plain preview, images
// draw as placeholders, links to pages as if the pages were gone, and the colours that
// come from the theme are the default ones.
export interface DrawResources {
  images?: ImageProvider
  pages?: PageLookup
  background?: string // the board's colour
  theme?: BoardTheme
}

const HAIRLINE_MARGIN = 1.001

// Where a drawing call is going, and the styling state that's worth not setting
// twice, since setting a canvas style parses it again.
export class DrawContext {
  private fillStyle: string | null = null
  private strokeStyle: string | null = null
  private lineWidth = -1
  private dash: string | null = null // a canvas keeps its dash from the last drawing, so it's unknown at first
  private fontName = ''

  readonly pixel: number // one device pixel, in world units

  // `zoom` is device pixels per world unit.
  constructor(readonly ctx: CanvasContext, readonly zoom: number, private readonly resources: DrawResources = {}) {
    this.pixel = 1 / zoom
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.textBaseline = 'alphabetic'
  }

  get images(): ImageProvider | undefined {
    return this.resources.images
  }

  get pages(): PageLookup | undefined {
    return this.resources.pages
  }

  get background(): string {
    return this.resources.background ?? this.theme.background
  }

  // The colours from the theme: selection, handles, placeholders, page links.
  get theme(): BoardTheme {
    return this.resources.theme ?? DEFAULT_BOARD_THEME
  }

  fill(color: string): void {
    if (color === this.fillStyle) return
    this.ctx.fillStyle = this.fillStyle = color
  }

  font(name: string): void {
    if (name === this.fontName) return
    this.ctx.font = this.fontName = name
  }

  stroke(color: string, width: number, lineStyle?: unknown): void {
    if (color !== this.strokeStyle) this.ctx.strokeStyle = this.strokeStyle = color
    // Never thinner than a pixel, or zoomed-out lines fade away.
    const drawn = Math.max(width, this.pixel)
    if (drawn !== this.lineWidth) this.ctx.lineWidth = this.lineWidth = drawn

    const dash = lineStyle === 'dashed' ? `${width * 3},${width * 3}` : lineStyle === 'dotted' ? this.dots(width) : ''
    if (dash !== this.dash) {
      this.ctx.setLineDash(dash ? dash.split(',').map(Number) : [])
      this.dash = dash
    }
  }

  // A dot is an almost empty dash that its round caps fill in. A line one device pixel
  // wide gets no caps from the browser, so there it would vanish, and a dot is one real
  // pixel instead. The margin covers a zoom that's a rounding error above that width.
  private dots(width: number): string {
    return width <= this.pixel * HAIRLINE_MARGIN ? `${this.pixel},${this.pixel * 2}` : `0.01,${width * 2}`
  }
}

export type CanvasContext = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D

// What a kind of item brings with it. Everything that differs between kinds lives
// here, so a new kind (video, PDF) is one more entry in the registry.
export interface ItemType {
  // Everything the item paints, in world units, ignoring rotation.
  localBounds(item: BoardItem): Box
  // Paints the item. The context is already turned for its rotation.
  draw(dc: DrawContext, item: BoardItem): void
  // Whether a point in the item's unrotated frame touches it, within `tolerance`.
  hitTest(item: BoardItem, x: number, y: number, tolerance: number): boolean
  // The same for its outline alone, for kinds that a click only selects there, so they
  // can go around other items.
  hitTestOutline?(item: BoardItem, x: number, y: number, tolerance: number): boolean
  // That outline as the corners of a closed polygon, ignoring rotation, for a marquee,
  // which only selects these kinds by their outline too. Curves are close enough.
  outlinePath?(item: BoardItem): { points: number[], strokeWidth: number }
  // A copy moved by (dx, dy). Only for kinds that hold more than a box.
  moved?(item: BoardItem, dx: number, dy: number): BoardItem
  // A copy with a transform baked in, as after a resize or rotate. Only for kinds
  // where that means more than changing the box.
  transformed?(item: BoardItem, m: Matrix): BoardItem
  // A copy laid out again after its style changed. Only for kinds whose box follows
  // from their style, as text's does from its font size.
  restyled?(item: BoardItem): BoardItem
  // Which settings and defaults this kind shares with others. See styles.ts.
  styleGroup: StyleGroup
  // Where arrows can attach, for kinds they can attach to.
  anchors?: Anchors
  // For kinds that can't be rotated, alone or along with others.
  keepsUpright?: boolean
  // For kinds that can't be resized, alone or along with others.
  fixedSize?: boolean
  // For kinds that snap to the grid on a board that has snapping on: when moved, or when
  // resized as well.
  gridSnap?: 'move' | 'moveAndResize'
  // For kinds that lay themselves out again when resized, rather than being stretched,
  // which a preview of a resize has to show. Some only do when they hold text.
  reflows?: boolean | ((item: BoardItem) => boolean)
  // How small a resize can make the item, at a given width, if it has limits at all.
  resizeLimits?(item: BoardItem, w: number): ResizeLimits | null
  // What marks the item as selected and counts for a marquee, for kinds that paint well
  // past it, as with a shadow. Otherwise, that's everything it paints.
  outline?(item: BoardItem): Box
  // How see-through the whole item is, for kinds that aren't solid.
  opacity?: number
  // For kinds that mark up what's under them: a click goes to that, if there's anything.
  clickThrough?: boolean
}

export type StyleGroup = 'shape' | 'connector' | 'pen' | 'highlighter' | 'text' | 'image' | 'stickyNote' | 'pageReference'

// The sides of an item an arrow can attach to.
export type AnchorSide = 'top' | 'right' | 'bottom' | 'left'

// In world units. `sameH` is its height if only its width changes.
export interface ResizeLimits {
  minW: number
  minH: number
  sameH: number
}

// One point per side, as fractions of the item's unrotated box.
export type Anchors = Record<AnchorSide, readonly [number, number]>

// The middle of each side of the box, which is on the outline of most kinds.
export const BOX_ANCHORS: Anchors = { top: [0.5, 0], right: [1, 0.5], bottom: [0.5, 1], left: [0, 0.5] }

// The fields that style an item.
export type LineStyle = 'solid' | 'dashed' | 'dotted'
export type Corners = 'rounded' | 'square'

export interface ItemStyle {
  stroke: string // on images, the border, where null or nothing leaves them without one
  strokeWidth: number
  lineStyle: LineStyle
  fill?: string | null // on shapes, where null or nothing leaves them unfilled, and on sticky notes
  corners?: Corners // on images, where nothing means rounded
  fontSize?: number // on text, sticky notes, and the text in shapes
  textColor?: string | null // the text in shapes, where null or nothing picks one that reads on the fill
}
