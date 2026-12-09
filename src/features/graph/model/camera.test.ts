import { describe, expect, it } from 'vitest'
import { MAX_ZOOM, MIN_ZOOM, fitBox, panBy, resized, screenToWorld, zoomAt, zoomStep } from './camera'

describe('screenToWorld', () => {
  it('goes by the camera', () => {
    expect(screenToWorld({ x: 100, y: 50, zoom: 2 }, 20, 40)).toEqual({ x: 110, y: 70 })
  })
})

describe('panBy', () => {
  it('moves the graph with the pointer, whatever the zoom', () => {
    const before = { x: 0, y: 0, zoom: 2 }
    const after = panBy(before, 10, 20)
    expect(screenToWorld(after, 10, 20)).toEqual(screenToWorld(before, 0, 0))
  })
})

describe('zoomAt', () => {
  it('keeps the point under the pointer in place', () => {
    const before = { x: 30, y: -10, zoom: 1 }
    const after = zoomAt(before, 200, 100, 2.5)
    const was = screenToWorld(before, 200, 100)
    const is = screenToWorld(after, 200, 100)
    expect(is.x).toBeCloseTo(was.x)
    expect(is.y).toBeCloseTo(was.y)
    expect(after.zoom).toBe(2.5)
  })

  it('stops at the zoom limits', () => {
    expect(zoomAt({ x: 0, y: 0, zoom: 1 }, 0, 0, 1000).zoom).toBe(MAX_ZOOM)
    expect(zoomAt({ x: 0, y: 0, zoom: 1 }, 0, 0, 0.0001).zoom).toBe(MIN_ZOOM)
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

describe('resized', () => {
  it('keeps what was in the middle there', () => {
    const before = { x: 10, y: 20, zoom: 2 }
    const after = resized(before, 800, 600, 400, 300)
    expect(screenToWorld(after, 200, 150)).toEqual(screenToWorld(before, 400, 300))
    expect(after.zoom).toBe(2)
  })
})

describe('fitBox', () => {
  it('centres the box', () => {
    const camera = fitBox({ x0: -100, y0: -50, x1: 100, y1: 50 }, 800, 600)
    const middle = screenToWorld(camera, 400, 300)
    expect(middle.x).toBeCloseTo(0)
    expect(middle.y).toBeCloseTo(0)
  })

  it('zooms out far enough to show a large graph', () => {
    const camera = fitBox({ x0: 0, y0: 0, x1: 4000, y1: 1000 }, 800, 600)
    const right = screenToWorld(camera, 800, 300)
    const left = screenToWorld(camera, 0, 300)
    expect(left.x).toBeLessThan(0)
    expect(right.x).toBeGreaterThan(4000)
  })

  it("doesn't zoom in on a small graph", () => {
    expect(fitBox({ x0: 0, y0: 0, x1: 10, y1: 10 }, 800, 600).zoom).toBe(1)
  })

  it('stops at the smallest zoom', () => {
    expect(fitBox({ x0: 0, y0: 0, x1: 1e7, y1: 1e7 }, 800, 600).zoom).toBe(MIN_ZOOM)
  })
})
