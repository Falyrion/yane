import { describe, expect, it } from 'vitest'
import { MAX_ZOOM, MIN_ZOOM, fitBox, panBy, parseCamera, screenToWorld, zoomAt, zoomStep } from './camera'

describe('zoomAt', () => {
  it('keeps the point under the cursor in place', () => {
    const before = { x: 100, y: -50, zoom: 0.5 }
    const after = zoomAt(before, 300, 200, 1.7)
    const a = screenToWorld(before, 300, 200)
    const b = screenToWorld(after, 300, 200)
    expect(b.x).toBeCloseTo(a.x)
    expect(b.y).toBeCloseTo(a.y)
    expect(after.zoom).toBeCloseTo(0.85)
  })

  it('stops at the zoom limits, still keeping the point in place', () => {
    const near = { x: 0, y: 0, zoom: MAX_ZOOM }
    const after = zoomAt(near, 10, 10, 2)
    expect(after).toEqual(near)
    expect(zoomAt({ x: 0, y: 0, zoom: MIN_ZOOM }, 10, 10, 0.5).zoom).toBe(MIN_ZOOM)
  })
})

describe('zoomStep', () => {
  it('moves by 25 percentage points', () => {
    expect(zoomStep(1, 1)).toBe(1.25)
    expect(zoomStep(1, -1)).toBe(0.75)
  })

  it('lands on a step from between two', () => {
    expect(zoomStep(0.37, 1)).toBe(0.5)
    expect(zoomStep(0.37, -1)).toBe(0.25)
    expect(zoomStep(MIN_ZOOM, 1)).toBe(0.25)
  })

  it('treats a zoom a rounding error off a step as on it', () => {
    expect(zoomStep(1 + 1e-12, 1)).toBe(1.25)
    expect(zoomStep(1 - 1e-12, -1)).toBe(0.75)
  })

  it('goes from the lowest step to the zoom limit', () => {
    expect(zoomStep(0.25, -1)).toBe(MIN_ZOOM)
    expect(zoomStep(0.15, -1)).toBe(MIN_ZOOM)
  })

  it('has nothing past the zoom limits', () => {
    expect(zoomStep(MIN_ZOOM, -1)).toBeNull()
    expect(zoomStep(MAX_ZOOM, 1)).toBeNull()
    expect(zoomStep(MAX_ZOOM - 0.1, 1)).toBe(MAX_ZOOM)
  })
})

describe('panBy', () => {
  it('moves the board by screen pixels at any zoom', () => {
    const before = { x: 0, y: 0, zoom: 2 }
    const after = panBy(before, 20, -10)
    expect(after).toEqual({ x: -10, y: 5, zoom: 2 })
  })
})

describe('fitBox', () => {
  it('shows the whole box, centred', () => {
    const box = { x0: 0, y0: 0, x1: 5000, y1: 1000 }
    const camera = fitBox(box, 1000, 500)
    const topLeft = screenToWorld(camera, 0, 0)
    const bottomRight = screenToWorld(camera, 1000, 500)
    expect(topLeft.x).toBeLessThanOrEqual(box.x0)
    expect(bottomRight.x).toBeGreaterThanOrEqual(box.x1)
    expect((topLeft.y + bottomRight.y) / 2).toBeCloseTo(500)
  })

  it("doesn't zoom out past the limit, even if the box then doesn't fit", () => {
    expect(fitBox({ x0: 0, y0: 0, x1: 100000, y1: 1000 }, 1000, 500).zoom).toBe(MIN_ZOOM)
  })

  it("doesn't zoom in past 100%", () => {
    expect(fitBox({ x0: 0, y0: 0, x1: 5, y1: 5 }, 1000, 500).zoom).toBe(1)
  })
})

describe('parseCamera', () => {
  it('accepts a camera and clamps its zoom', () => {
    expect(parseCamera({ x: 1, y: 2, zoom: 0.5 })).toEqual({ x: 1, y: 2, zoom: 0.5 })
    expect(parseCamera({ x: 1, y: 2, zoom: 1e9 })?.zoom).toBe(MAX_ZOOM)
  })

  it('refuses anything else', () => {
    for (const value of [null, 1, 'x', {}, { x: 1, y: 2 }, { x: '1', y: 2, zoom: 1 }, { x: 1, y: 2, zoom: 0 }, { x: Infinity, y: 2, zoom: 1 }]) {
      expect(parseCamera(value)).toBeNull()
    }
  })
})
