import { drawItems } from '@/features/editor-whiteboard/items/registry'
import { DrawContext } from '@/features/editor-whiteboard/items/types'
import { boxesMeet, inflate } from '@/features/editor-whiteboard/model/geometry'
import { GRID_CELL } from '@/features/editor-whiteboard/model/grid'
import { DEFAULT_BOARD_THEME } from '@/features/editor-whiteboard/renderer/boardTheme'
import type { CanvasContext } from '@/features/editor-whiteboard/items/types'
import type { Camera } from '@/features/editor-whiteboard/model/camera'
import type { Box } from '@/features/editor-whiteboard/model/geometry'
import type { Backdrop, BoardRenderer, RenderSource } from '@/features/editor-whiteboard/renderer/types'

// Draws a board through cached tiles, at every zoom. Panning then only copies images,
// so it costs the same however much is on the board.
//
// Tiles come in power-of-two zoom tiers, each tile TILE_PX square. A frame copies the
// current tier's tiles to the screen and builds the missing ones until its time
// budget runs out. A tile not built yet shows a stale copy or another tier's tile
// stretched, so nothing goes blank while there's something to show. Once the camera
// has stopped and every tile is ready, the view is drawn once more at its exact zoom,
// so text is sharp at rest.

const TILE_PX = 512
const MIN_CACHED_TILES = 256 // about 1 MB each
const FRAME_BUDGET_MS = 6
const MAX_TIERS_UP = 4 // how much coarser a stand-in tile may be
const SHARP_AFTER_MS = 120
const SHARP_MAX_ITEMS = 8000 // beyond this, a sharp pass would be a visible hitch
const INVALIDATE_ALL_OVER = 2000 // changes at once where dropping every tile is cheaper
const GRID_MIN_PX = 16 // closest the grid's dots come on screen
const GRID_DOT_RADIUS_PX = 1.1

interface Tile {
  canvas: OffscreenCanvas
  tier: number
  x0: number // its world box
  y0: number
  span: number
  stale: boolean
}

const tileKey = (tier: number, tx: number, ty: number) => `${tier}:${tx}:${ty}`

// How far outside its box an item can paint at this zoom, since nothing is drawn
// thinner than a pixel.
const zoomPadding = (zoom: number) => 2 / zoom

export class TileRenderer implements BoardRenderer {
  private readonly canvas = document.createElement('canvas')
  private readonly ctx: CanvasRenderingContext2D
  private readonly tiles = new Map<string, Tile>() // oldest first
  private camera: Camera = { x: 0, y: 0, zoom: 1 }
  private backdrop: Backdrop = { color: DEFAULT_BOARD_THEME.background, gridColor: null }
  private width = 0
  private height = 0
  private dpr = 1
  private frameId = 0
  private sharpTimer: ReturnType<typeof setTimeout> | undefined
  private settledWaiters: (() => void)[] = []
  private isSettled = false

  constructor(host: HTMLElement, private readonly source: RenderSource) {
    this.canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block'
    host.append(this.canvas)
    this.ctx = this.canvas.getContext('2d', { alpha: false })!
  }

  setViewport(width: number, height: number, dpr: number): void {
    if (width === this.width && height === this.height && dpr === this.dpr) return
    this.width = width
    this.height = height
    this.dpr = dpr
    this.canvas.width = Math.round(width * dpr)
    this.canvas.height = Math.round(height * dpr)
    // Resizing a canvas clears it, so it's drawn again now rather than a frame late.
    cancelAnimationFrame(this.frameId)
    this.frameId = 0
    this.isSettled = false
    this.frame()
  }

  setCamera(camera: Camera): void {
    this.camera = camera
    this.requestFrame()
  }

  setBackdrop(backdrop: Backdrop): void {
    if (backdrop.color === this.backdrop.color && backdrop.gridColor === this.backdrop.gridColor) return
    this.backdrop = backdrop
    this.tiles.clear()
    this.requestFrame()
  }

  restyle(): void {
    this.tiles.clear()
    this.requestFrame()
  }

  // Paints what's behind the items over a world box. The context maps world to pixels
  // already, at `zoom` pixels per unit.
  private paintBackdrop(ctx: CanvasContext, box: Box, zoom: number) {
    const { color, gridColor } = this.backdrop
    ctx.fillStyle = color
    ctx.fillRect(box.x0, box.y0, box.x1 - box.x0, box.y1 - box.y0)
    if (!gridColor) return

    // A dot where grid lines would cross, the same size on screen at any zoom. Zoomed
    // out, only every fifth dot stays, so they never crowd into a texture.
    let cell = GRID_CELL
    while (cell * zoom < GRID_MIN_PX) cell *= 5
    const r = GRID_DOT_RADIUS_PX / zoom
    // A repaint covers only part of a tile, so a dot just outside it that reaches in is
    // drawn too, or the repaint would cut it in half.
    const x0 = Math.ceil((box.x0 - r) / cell) * cell
    const y0 = Math.ceil((box.y0 - r) / cell) * cell
    ctx.beginPath()
    for (let x = x0; x <= box.x1 + r; x += cell) {
      for (let y = y0; y <= box.y1 + r; y += cell) {
        ctx.moveTo(x + r, y)
        ctx.arc(x, y, r, 0, 2 * Math.PI)
      }
    }
    ctx.fillStyle = gridColor
    ctx.fill()
  }

  invalidate(changed: Box[]): void {
    if (changed.length > INVALIDATE_ALL_OVER) {
      for (const tile of this.tiles.values()) tile.stale = true
    } else {
      const tier = this.currentTier()
      for (const [key, tile] of this.tiles) {
        const box = inflate({ x0: tile.x0, y0: tile.y0, x1: tile.x0 + tile.span, y1: tile.y0 + tile.span }, zoomPadding(2 ** tile.tier))
        if (!changed.some((area) => boxesMeet(area, box))) continue
        // Only the tier on screen is worth keeping until its replacement is ready.
        if (tile.tier === tier) tile.stale = true
        else this.tiles.delete(key)
      }
    }
    this.requestFrame()
  }

  // Redraws the areas in the current tier's tiles, and on screen unless a frame is about
  // to copy those tiles there anyway. Other tiers keep what they had, since they're only
  // ever stand-ins for a moment.
  repaint(changed: Box[]): void {
    if (changed.length === 0) return
    const tier = this.currentTier()
    for (const tile of this.tiles.values()) {
      if (tile.tier !== tier || tile.stale) continue
      const zoom = 2 ** tier
      const tileBox = { x0: tile.x0, y0: tile.y0, x1: tile.x0 + tile.span, y1: tile.y0 + tile.span }
      const areas = changed.filter((area) => boxesMeet(area, tileBox))
      if (areas.length === 0) continue
      const ctx = tile.canvas.getContext('2d', { alpha: false })!
      ctx.setTransform(zoom, 0, 0, zoom, -tile.x0 * zoom, -tile.y0 * zoom)
      for (const area of areas) this.paintArea(ctx, area, zoom, tile.x0, tile.y0)
    }

    if (this.frameId || this.width === 0 || this.height === 0) return
    const { camera, ctx, dpr } = this
    const view = { x0: camera.x, y0: camera.y, x1: camera.x + this.width / camera.zoom, y1: camera.y + this.height / camera.zoom }
    const scale = camera.zoom * dpr
    ctx.setTransform(scale, 0, 0, scale, -camera.x * scale, -camera.y * scale)
    for (const area of changed) {
      if (boxesMeet(area, view)) this.paintArea(ctx, area, scale, camera.x, camera.y)
    }
  }

  // Draws everything in a world area again, clipped to it. The area is widened to whole
  // device pixels, counted from `originX`/`originY`, which are at a pixel's corner, so
  // its edges don't blend the old picture with the new.
  private paintArea(ctx: CanvasContext, area: Box, zoom: number, originX: number, originY: number) {
    const padded = inflate(area, zoomPadding(zoom))
    const box = {
      x0: originX + Math.floor((padded.x0 - originX) * zoom) / zoom,
      y0: originY + Math.floor((padded.y0 - originY) * zoom) / zoom,
      x1: originX + Math.ceil((padded.x1 - originX) * zoom) / zoom,
      y1: originY + Math.ceil((padded.y1 - originY) * zoom) / zoom,
    }
    ctx.save()
    ctx.beginPath()
    ctx.rect(box.x0, box.y0, box.x1 - box.x0, box.y1 - box.y0)
    ctx.clip()
    this.paintBackdrop(ctx, box, zoom)
    drawItems(new DrawContext(ctx, zoom, this.source), this.source.itemsIn(inflate(box, zoomPadding(zoom))))
    ctx.restore()
  }

  whenSettled(): Promise<void> {
    if (this.isSettled) return Promise.resolve()
    return new Promise((resolve) => this.settledWaiters.push(resolve))
  }

  destroy(): void {
    cancelAnimationFrame(this.frameId)
    clearTimeout(this.sharpTimer)
    this.settle()
    this.tiles.clear()
    this.canvas.remove()
  }

  private requestFrame() {
    this.isSettled = false
    clearTimeout(this.sharpTimer)
    if (this.frameId) return
    this.frameId = requestAnimationFrame(() => {
      this.frameId = 0
      this.frame()
    })
  }

  private settle() {
    this.isSettled = true
    for (const resolve of this.settledWaiters) resolve()
    this.settledWaiters = []
  }

  private currentTier(): number {
    return Math.ceil(Math.log2(this.camera.zoom * this.dpr))
  }

  private frame() {
    if (this.width === 0 || this.height === 0) {
      this.settle()
      return
    }

    const { camera } = this
    const tier = this.currentTier()
    const span = TILE_PX / 2 ** tier
    const tx0 = Math.floor(camera.x / span)
    const ty0 = Math.floor(camera.y / span)
    const tx1 = Math.floor((camera.x + this.width / camera.zoom) / span)
    const ty1 = Math.floor((camera.y + this.height / camera.zoom) / span)

    const ready = this.buildNeeded(tier, tx0, ty0, tx1, ty1)

    const { ctx } = this
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.fillStyle = this.backdrop.color
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height)
    for (let ty = ty0; ty <= ty1; ty++) {
      for (let tx = tx0; tx <= tx1; tx++) this.blit(tier, tx, ty)
    }

    if (!ready) {
      this.requestFrame()
      return
    }
    this.settle()
    this.sharpTimer = setTimeout(() => this.drawSharp(), SHARP_AFTER_MS)
  }

  // Builds missing and stale tiles nearest the middle first, for as long as the
  // budget allows, and at least one per frame. Returns whether all are done now.
  private buildNeeded(tier: number, tx0: number, ty0: number, tx1: number, ty1: number): boolean {
    const needed: { tx: number, ty: number, distance: number }[] = []
    const midX = (tx0 + tx1) / 2
    const midY = (ty0 + ty1) / 2
    for (let ty = ty0; ty <= ty1; ty++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        const tile = this.touch(tileKey(tier, tx, ty))
        if (tile && !tile.stale) continue
        needed.push({ tx, ty, distance: (tx - midX) ** 2 + (ty - midY) ** 2 })
      }
    }
    needed.sort((a, b) => a.distance - b.distance)

    const stopAt = performance.now() + FRAME_BUDGET_MS
    let built = 0
    for (const { tx, ty } of needed) {
      if (built > 0 && performance.now() >= stopAt) break
      this.buildTile(tier, tx, ty)
      built++
    }
    this.evict((tx1 - tx0 + 1) * (ty1 - ty0 + 1))
    return built === needed.length
  }

  // Looks a tile up and marks it as the most recently used.
  private touch(key: string): Tile | undefined {
    const tile = this.tiles.get(key)
    if (tile) {
      this.tiles.delete(key)
      this.tiles.set(key, tile)
    }
    return tile
  }

  private evict(visibleCount: number) {
    const limit = Math.max(MIN_CACHED_TILES, visibleCount * 2)
    for (const key of this.tiles.keys()) {
      if (this.tiles.size <= limit) break
      this.tiles.delete(key)
    }
  }

  private buildTile(tier: number, tx: number, ty: number) {
    const zoom = 2 ** tier
    const span = TILE_PX / zoom
    const x0 = tx * span
    const y0 = ty * span
    const key = tileKey(tier, tx, ty)

    const canvas = this.tiles.get(key)?.canvas ?? new OffscreenCanvas(TILE_PX, TILE_PX)
    const ctx = canvas.getContext('2d', { alpha: false })!
    ctx.setTransform(zoom, 0, 0, zoom, -x0 * zoom, -y0 * zoom)
    this.paintBackdrop(ctx, { x0, y0, x1: x0 + span, y1: y0 + span }, zoom)
    const items = this.source.itemsIn(inflate({ x0, y0, x1: x0 + span, y1: y0 + span }, zoomPadding(zoom)))
    drawItems(new DrawContext(ctx, zoom, this.source), items)

    this.tiles.delete(key)
    this.tiles.set(key, { canvas, tier, x0, y0, span, stale: false })
  }

  // Copies a tile, or the best stand-in for it, to its place on screen.
  private blit(tier: number, tx: number, ty: number) {
    const tile = this.tiles.get(tileKey(tier, tx, ty))
    if (tile) {
      this.copyTo(tile.canvas, 0, 0, TILE_PX, tier, tx, ty)
      return
    }

    // A coarser tile, stretched.
    for (let up = 1; up <= MAX_TIERS_UP; up++) {
      const factor = 2 ** up
      const parent = this.tiles.get(tileKey(tier - up, Math.floor(tx / factor), Math.floor(ty / factor)))
      if (!parent) continue
      const size = TILE_PX / factor
      const sx = (((tx % factor) + factor) % factor) * size
      const sy = (((ty % factor) + factor) % factor) * size
      this.copyTo(parent.canvas, sx, sy, size, tier, tx, ty)
      return
    }

    // The four finer tiles it's made of, for whichever exist, as when zooming out.
    for (let cy = 0; cy < 2; cy++) {
      for (let cx = 0; cx < 2; cx++) {
        const child = this.tiles.get(tileKey(tier + 1, tx * 2 + cx, ty * 2 + cy))
        if (child) this.copyTo(child.canvas, 0, 0, TILE_PX, tier + 1, tx * 2 + cx, ty * 2 + cy)
      }
    }
  }

  // Draws a square part of a tile image over the screen area of tile (tx, ty). The
  // area is snapped to whole device pixels, so neighbouring tiles meet with no seam.
  private copyTo(image: OffscreenCanvas, sx: number, sy: number, size: number, tier: number, tx: number, ty: number) {
    const span = TILE_PX / 2 ** tier
    const { camera, dpr } = this
    const toX = (world: number) => Math.round((world - camera.x) * camera.zoom * dpr)
    const toY = (world: number) => Math.round((world - camera.y) * camera.zoom * dpr)
    const left = toX(tx * span)
    const top = toY(ty * span)
    this.ctx.drawImage(image, sx, sy, size, size, left, top, toX((tx + 1) * span) - left, toY((ty + 1) * span) - top)
  }

  // Draws the view directly at its exact zoom, unless that would take too long.
  private drawSharp() {
    const { camera, ctx, dpr } = this
    const view = {
      x0: camera.x,
      y0: camera.y,
      x1: camera.x + this.width / camera.zoom,
      y1: camera.y + this.height / camera.zoom,
    }
    const items = this.source.itemsIn(inflate(view, zoomPadding(camera.zoom)))
    if (items.length > SHARP_MAX_ITEMS) return

    const scale = camera.zoom * dpr
    ctx.setTransform(scale, 0, 0, scale, -camera.x * scale, -camera.y * scale)
    this.paintBackdrop(ctx, view, scale)
    drawItems(new DrawContext(ctx, scale, this.source), items)
  }
}
