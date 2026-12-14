// ------------------------------------------------------------------------------
// Two fingers on a view that can be zoomed: spreading them zooms, and moving them
// together pans. The view passes its pointer events on and gets back whether each one is
// part of a pinch, and so isn't a press of its own.
//
// The element needs `touch-action: none`, or the browser zooms the whole page instead.
// ------------------------------------------------------------------------------

// What the fingers did since the pinch began. Measured from the beginning rather than
// since the last event, so spreading them past the zoom limit and back ends up where it was.
export interface PinchChange {
  clientX: number // the middle between the fingers
  clientY: number
  dx: number // how far that middle has moved
  dy: number
  scale: number // how many times further apart they are
}

export interface PinchHandlers {
  // A second finger came down. What the first one started should be undone, as it was
  // only part of this. Also called when the pinch carries on with other fingers.
  start(): void
  move(change: PinchChange): void
  // The last finger is up.
  end(): void
}

const MIN_DISTANCE_PX = 1 // fingers can't be on the same spot, but browsers may say so

export class PinchGesture {
  private readonly touches = new Map<number, { x: number, y: number }>()
  private from: { x: number, y: number, distance: number } | null = null
  // Stays on until every finger is up, so the one left behind doesn't start to draw.
  private active = false

  constructor(private readonly handlers: PinchHandlers) {}

  down(event: PointerEvent): boolean {
    if (event.pointerType !== 'touch') return this.active
    // The first finger down, so any other still known here went up unseen.
    if (event.isPrimary) this.reset()
    this.touches.set(event.pointerId, { x: event.clientX, y: event.clientY })
    if (this.touches.size === 2) this.begin()
    return this.active
  }

  move(event: PointerEvent): boolean {
    if (!this.touches.has(event.pointerId)) return this.active
    this.touches.set(event.pointerId, { x: event.clientX, y: event.clientY })
    if (this.from) {
      const { x, y, distance } = this.measure()
      this.handlers.move({
        clientX: x,
        clientY: y,
        dx: x - this.from.x,
        dy: y - this.from.y,
        scale: distance / this.from.distance,
      })
    }
    return this.active
  }

  // Also for a cancelled pointer.
  up(event: PointerEvent): boolean {
    const wasActive = this.active
    if (!this.touches.delete(event.pointerId) || !wasActive) return wasActive
    if (this.touches.size >= 2) this.begin()
    else this.from = null
    if (this.touches.size === 0) this.reset()
    return true
  }

  private begin() {
    this.active = true
    this.from = this.measure()
    this.handlers.start()
  }

  private reset() {
    this.touches.clear()
    this.from = null
    if (!this.active) return
    this.active = false
    this.handlers.end()
  }

  // Between the first two fingers; any more don't count.
  private measure() {
    const [a, b] = this.touches.values()
    return {
      x: (a.x + b.x) / 2,
      y: (a.y + b.y) / 2,
      distance: Math.max(Math.hypot(b.x - a.x, b.y - a.y), MIN_DISTANCE_PX),
    }
  }
}
