// What part of the graph is on screen. (x, y) is the world point at the top-left corner,
// and zoom is screen pixels per world unit.
export interface Camera {
  x: number
  y: number
  zoom: number
}

export interface Box {
  x0: number
  y0: number
  x1: number
  y1: number
}

export const MIN_ZOOM = 0.05
export const MAX_ZOOM = 4
export const ZOOM_STEP = 0.25

const ON_STEP_TOLERANCE = 1e-6 // a zoom this close to a step counts as on it
const FIT_MAX_ZOOM = 1 // so a few dots don't open filling the screen
const FIT_PADDING = 48 // screen pixels left around a fitted graph

const clampZoom = (zoom: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom))

export function screenToWorld(camera: Camera, sx: number, sy: number): { x: number, y: number } {
  return { x: camera.x + sx / camera.zoom, y: camera.y + sy / camera.zoom }
}

// Moves the view by a distance in screen pixels. A positive distance moves the graph
// that way, as when dragging it.
export function panBy(camera: Camera, dx: number, dy: number): Camera {
  return { x: camera.x - dx / camera.zoom, y: camera.y - dy / camera.zoom, zoom: camera.zoom }
}

// Zooms by `factor`, keeping the world point under the screen point (sx, sy) in place.
export function zoomAt(camera: Camera, sx: number, sy: number, factor: number): Camera {
  const zoom = clampZoom(camera.zoom * factor)
  const world = screenToWorld(camera, sx, sy)
  return { x: world.x - sx / zoom, y: world.y - sy / zoom, zoom }
}

// The next step up or down from `zoom`. From between two steps, as the wheel can leave it,
// that's the nearest one in that direction, and past the last step it's the zoom limit.
// Null if the zoom is already at that limit.
export function zoomStep(zoom: number, direction: 1 | -1): number | null {
  const steps = zoom / ZOOM_STEP
  const next = direction > 0 ? Math.floor(steps + ON_STEP_TOLERANCE) + 1 : Math.ceil(steps - ON_STEP_TOLERANCE) - 1
  const target = clampZoom(next * ZOOM_STEP)
  return Math.abs(target - zoom) > ON_STEP_TOLERANCE ? target : null
}

// The same view after the screen changed size: what was in the middle stays there.
export function resized(camera: Camera, oldWidth: number, oldHeight: number, width: number, height: number): Camera {
  return {
    x: camera.x + (oldWidth - width) / 2 / camera.zoom,
    y: camera.y + (oldHeight - height) / 2 / camera.zoom,
    zoom: camera.zoom,
  }
}

// Shows the whole box, centred.
export function fitBox(box: Box, width: number, height: number): Camera {
  const boxW = Math.max(box.x1 - box.x0, 1)
  const boxH = Math.max(box.y1 - box.y0, 1)
  const availableW = Math.max(width - FIT_PADDING * 2, 1)
  const availableH = Math.max(height - FIT_PADDING * 2, 1)
  const zoom = clampZoom(Math.min(FIT_MAX_ZOOM, availableW / boxW, availableH / boxH))
  return {
    x: (box.x0 + box.x1) / 2 - width / 2 / zoom,
    y: (box.y0 + box.y1) / 2 - height / 2 / zoom,
    zoom,
  }
}
