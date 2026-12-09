// Where newly added images go: side by side in a row, centred on a point. Each shows at
// its own size at the current zoom, unless that would take over the view.

const MAX_VIEW_SHARE = 0.6 // of the view's width and height, for one image
const GAP_PX = 16

export interface PlacedImage {
  x: number
  y: number
  w: number
  h: number
}

// Sizes in image pixels, the view's size in screen pixels, and the centre in world units.
export function placeImages(
  sizes: { width: number, height: number }[],
  centre: { x: number, y: number },
  view: { width: number, height: number, zoom: number },
): PlacedImage[] {
  const boxes = sizes.map(({ width, height }) => {
    const fit = Math.min(1, (view.width * MAX_VIEW_SHARE) / width, (view.height * MAX_VIEW_SHARE) / height)
    return { w: (width * fit) / view.zoom, h: (height * fit) / view.zoom }
  })

  const gap = GAP_PX / view.zoom
  const total = boxes.reduce((sum, box) => sum + box.w, 0) + gap * (boxes.length - 1)
  let x = centre.x - total / 2
  return boxes.map(({ w, h }) => {
    const placed = { x, y: centre.y - h / 2, w, h }
    x += w + gap
    return placed
  })
}
