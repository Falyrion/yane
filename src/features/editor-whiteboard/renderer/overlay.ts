import { DrawContext } from '@/features/editor-whiteboard/items/types'
import type { DrawResources } from '@/features/editor-whiteboard/items/types'
import type { Camera } from '@/features/editor-whiteboard/model/camera'

// A transparent canvas above the board for whatever is moving right now: the stroke
// being drawn, a shape being dragged out, items being moved, the marquee. It holds
// little, so redrawing it every frame costs little however big the board is.
export class BoardOverlay {
  private readonly canvas = document.createElement('canvas')
  private readonly ctx: CanvasRenderingContext2D
  private camera: Camera = { x: 0, y: 0, zoom: 1 }
  private dpr = 1
  private frameId = 0

  constructor(host: HTMLElement, private readonly paint: (dc: DrawContext) => void, private readonly resources?: DrawResources) {
    this.canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;pointer-events:none'
    host.append(this.canvas)
    this.ctx = this.canvas.getContext('2d')!
  }

  setViewport(width: number, height: number, dpr: number): void {
    this.dpr = dpr
    this.canvas.width = Math.round(width * dpr)
    this.canvas.height = Math.round(height * dpr)
    this.request()
  }

  setCamera(camera: Camera): void {
    this.camera = camera
    this.request()
  }

  request(): void {
    if (this.frameId) return
    this.frameId = requestAnimationFrame(() => {
      this.frameId = 0
      this.frame()
    })
  }

  // Redraws before this frame reaches the screen, rather than in the next one.
  drawNow(): void {
    cancelAnimationFrame(this.frameId)
    this.frameId = 0
    this.frame()
  }

  destroy(): void {
    cancelAnimationFrame(this.frameId)
    this.canvas.remove()
  }

  private frame() {
    const { ctx, camera, dpr } = this
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height)
    const scale = camera.zoom * dpr
    ctx.setTransform(scale, 0, 0, scale, -camera.x * scale, -camera.y * scale)
    this.paint(new DrawContext(ctx, scale, this.resources))
  }
}
