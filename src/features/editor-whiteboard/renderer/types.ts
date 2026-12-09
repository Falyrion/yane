import type { BoardItem, DrawResources } from '@/features/editor-whiteboard/items/types'
import type { Camera } from '@/features/editor-whiteboard/model/camera'
import type { Box } from '@/features/editor-whiteboard/model/geometry'

// All the renderer knows about a board.
export interface RenderSource extends DrawResources {
  // The items whose box meets `box`, in z-order.
  itemsIn(box: Box): BoardItem[]
}

// What's behind the items: a solid colour, and optionally graph paper.
export interface Backdrop {
  color: string
  gridColor: string | null
}

// Puts a board on screen. The board model and the tools only ever see this, so a
// different renderer can replace the tiled one without touching them.
export interface BoardRenderer {
  // The size of the view in CSS pixels, and device pixels per CSS pixel.
  setViewport(width: number, height: number, dpr: number): void
  setCamera(camera: Camera): void
  setBackdrop(backdrop: Backdrop): void
  // Everything looks different now, as after the theme changed the colours items use.
  restyle(): void
  // These world areas look different now.
  invalidate(changed: Box[]): void
  // These world areas look different now, though nothing in them moved, as when a GIF
  // shows its next frame. Only they are drawn again, and straight away, which is
  // cheaper than invalidating when it happens many times a second.
  repaint(changed: Box[]): void
  // Resolves once the current view is fully drawn.
  whenSettled(): Promise<void>
  destroy(): void
}
